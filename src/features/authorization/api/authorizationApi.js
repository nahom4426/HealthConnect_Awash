import ApiService from "@/service/ApiService";

const api = new ApiService();
const basePath = "/claimconnect/authorization";

export function getAuthorization(authorizationUuid) {
  return api
    .addAuthenticationHeader()
    .get(`${basePath}/${authorizationUuid}`);
}

export function getAuthorizations(query = {}) {
  return api.addAuthenticationHeader().get(`${basePath}/all`, {
    params: query,
  });
}

export function changeAuthorizationStatus(
  authorizationUuid,
  { status, endDate, activeDays, amount } = {}
) {
  return api.addAuthenticationHeader().put(
    `${basePath}/changeStatus/${authorizationUuid}`,
    {},
    {
      params: { status, endDate, activeDays, amount },
    }
  );
}

/**
 * { total } authorizations requested and not decided yet. Polled in the background for the menu badge, so it
 * goes straight to axios (no error toast). Resolves to the summary, or null when it could not be read.
 */
export async function getRequestedAuthorizationSummary() {
  try {
    const res = await api.addAuthenticationHeader().api.get(`${basePath}/requested/summary`);
    return res?.data ?? null;
  } catch {
    return null;
  }
}
