export function getApiErrorMessage(error, fallback) {
  const data = error?.response?.data;
  if (Array.isArray(data?.details) && data.details.length > 0) {
    return data.details.map((item) => item.message).filter(Boolean).join(" ");
  }
  if (typeof data?.message === "string" && data.message) return data.message;
  if (typeof data?.error === "string" && data.error) return data.error;
  if (!error?.response) {
    return "Cannot reach the ChessMind API. Check that the backend is running and its URL is configured.";
  }
  return fallback;
}
