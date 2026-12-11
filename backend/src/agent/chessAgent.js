import { Annotation, StateGraph, START, END } from "@langchain/langgraph";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { HumanMessage, SystemMessage, ToolMessage } from "@langchain/core/messages";
import { createChessTools } from "../tools/chessTools.js";
import { query } from "../config/db.js";

const AgentState = Annotation.Root({
  messages: Annotation({
    reducer: (x, y) => x.concat(y),
    default: () => [],
  }),
  plan: Annotation({
    reducer: (_, y) => y,
    default: () => [],
  }),
  toolLogs: Annotation({
    reducer: (x, y) => x.concat(y),
    default: () => [],
  }),
  pendingApproval: Annotation({
    reducer: (_, y) => y,
    default: () => null,
  }),
  turns: Annotation({
    reducer: (x, y) => x + y,
    default: () => 0,
  }),
});

export async function runChessAgent({ userId, goal, context = {}, approvedAction = null }) {
  const llm = new ChatGoogleGenerativeAI({
    model: "gemini-2.0-flash",
    apiKey: process.env.GOOGLE_API_KEY,
    temperature: 0.2,
  });

  const { lcTools, registry } = createChessTools(userId);
  const llmWithTools = llm.bindTools(lcTools);

  if (approvedAction) {
    const def = registry[approvedAction.toolName];
    if (!def) throw new Error(`Unknown tool: ${approvedAction.toolName}`);

    const start = Date.now();
    try {
      const validatedInput = def.schema.parse(approvedAction.inputs);
      const output = await def.execute(validatedInput);
      const timeTakenMs = Date.now() - start;

      const logEntry = {
        name: approvedAction.toolName,
        inputs: validatedInput,
        output,
        timeTakenMs,
        status: "approved_and_executed",
      };

      await query(
        `INSERT INTO agent_logs (user_id, goal, plan, tool_calls, final_response, status)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          userId,
          `Approved action: ${approvedAction.toolName}`,
          JSON.stringify(["Execute user-approved risky action"]),
          JSON.stringify([logEntry]),
          `Executed ${approvedAction.toolName}: ${JSON.stringify(output)}`,
          "completed",
        ]
      );

      return {
        plan: ["Execute user-approved risky action"],
        toolLogs: [logEntry],
        pendingApproval: null,
        finalResponse: `Action approved and completed: ${output.message || JSON.stringify(output)}`,
      };
    } catch (err) {
      return {
        plan: ["Execute user-approved risky action"],
        toolLogs: [
          {
            name: approvedAction.toolName,
            inputs: approvedAction.inputs,
            output: { error: err.message },
            timeTakenMs: Date.now() - start,
            status: "failed",
          },
        ],
        pendingApproval: null,
        finalResponse: `Approved action failed: ${err.message}`,
      };
    }
  }

  async function plannerNode() {
    const planPrompt = [
      new SystemMessage(
        `You are ChessMind AI Planner. Given a user goal and optional chess context (FEN, PGN, Lichess username), return ONLY a JSON array of 2-4 concise steps you will follow using your tools (Stockfish evaluation, Lichess Opening Explorer, Lichess Games API, Player DB).`
      ),
      new HumanMessage(`Goal: ${goal}\nContext: ${JSON.stringify(context)}`),
    ];
    try {
      const res = await llm.invoke(planPrompt);
      const match = String(res.content).match(/\[[\s\S]*\]/);
      const steps = match ? JSON.parse(match[0]) : ["Analyze request", "Select tools", "Synthesize coaching advice"];
      return { plan: steps };
    } catch {
      return { plan: ["Understand user goal", "Invoke relevant chess tools", "Provide coaching summary"] };
    }
  }

  async function agentNode(state) {
    const systemPrompt = new SystemMessage(
      `You are ChessMind AI, an expert chess coach and analytical agent.
Follow your plan: ${JSON.stringify(state.plan)}.
Use function calling to gather real data before answering. Never invent Stockfish scores or opening statistics.
If a tool returns empty results or an error, explain it honestly or adapt your strategy.
Context provided by UI: ${JSON.stringify(context)}.`
    );

    const response = await llmWithTools.invoke([systemPrompt, ...state.messages]);
    return { messages: [response], turns: 1 };
  }

  async function toolNode(state) {
    const lastMessage = state.messages[state.messages.length - 1];
    const toolCalls = lastMessage.tool_calls || [];
    const newToolMessages = [];
    const newLogs = [];

    for (const tc of toolCalls) {
      const def = registry[tc.name];
      const start = Date.now();

      if (!def) {
        const errOut = { error: `Tool '${tc.name}' is not registered.` };
        newLogs.push({ name: tc.name, inputs: tc.args, output: errOut, timeTakenMs: 0, status: "error" });
        newToolMessages.push(new ToolMessage({ tool_call_id: tc.id, content: JSON.stringify(errOut) }));
        continue;
      }

      if (def.risky) {
        return {
          pendingApproval: {
            toolName: tc.name,
            inputs: tc.args,
            reason: "This action permanently modifies or deletes data in your database.",
          },
          toolLogs: [
            {
              name: tc.name,
              inputs: tc.args,
              output: { status: "Awaiting explicit user approval" },
              timeTakenMs: Date.now() - start,
              status: "awaiting_approval",
            },
          ],
        };
      }

      try {
        const validatedArgs = def.schema.parse(tc.args);
        const result = await def.execute(validatedArgs);
        const timeTakenMs = Date.now() - start;

        newLogs.push({
          name: tc.name,
          inputs: validatedArgs,
          output: result,
          timeTakenMs,
          status: "success",
        });

        newToolMessages.push(
          new ToolMessage({
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          })
        );
      } catch (err) {
        const timeTakenMs = Date.now() - start;
        const errOut = { error: err.message };
        newLogs.push({
          name: tc.name,
          inputs: tc.args,
          output: errOut,
          timeTakenMs,
          status: "error",
        });
        newToolMessages.push(
          new ToolMessage({
            tool_call_id: tc.id,
            content: JSON.stringify(errOut),
          })
        );
      }
    }

    return { messages: newToolMessages, toolLogs: newLogs };
  }

  function routeAfterAgent(state) {
    if (state.turns >= 6) return END;
    const last = state.messages[state.messages.length - 1];
    if (last?.tool_calls?.length > 0) return "tools";
    return END;
  }

  function routeAfterTools(state) {
    if (state.pendingApproval) return END;
    return "agent";
  }

  const graph = new StateGraph(AgentState)
    .addNode("planner", plannerNode)
    .addNode("agent", agentNode)
    .addNode("tools", toolNode)
    .addEdge(START, "planner")
    .addEdge("planner", "agent")
    .addConditionalEdges("agent", routeAfterAgent, { tools: "tools", [END]: END })
    .addConditionalEdges("tools", routeAfterTools, { agent: "agent", [END]: END })
    .compile();

  const finalState = await graph.invoke({
    messages: [new HumanMessage(goal)],
  });

  const lastMsg = finalState.messages[finalState.messages.length - 1];
  const finalResponse = finalState.pendingApproval
    ? `Approval required before running '${finalState.pendingApproval.toolName}'. Please review and confirm.`
    : typeof lastMsg?.content === "string"
    ? lastMsg.content
    : JSON.stringify(lastMsg?.content || "Done.");

  await query(
    `INSERT INTO agent_logs (user_id, goal, plan, tool_calls, final_response, status)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      userId,
      goal,
      JSON.stringify(finalState.plan),
      JSON.stringify(finalState.toolLogs),
      finalResponse,
      finalState.pendingApproval ? "awaiting_approval" : "completed",
    ]
  );

  return {
    plan: finalState.plan,
    toolLogs: finalState.toolLogs,
    pendingApproval: finalState.pendingApproval,
    finalResponse,
  };
}
