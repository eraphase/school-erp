import { apiRequest } from "./apiClient";

export async function loginApi(schoolCode, username, password) {
  return await apiRequest("/auth/login", {
    method: "POST",
    body: JSON.stringify({ schoolCode, username, password }),
  });
}
