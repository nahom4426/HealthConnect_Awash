// Provider change requests for a payer-provider contract (payer backend "price negotiation").
// A request (batch) holds lines: UPDATE (change code, name or price of an eligible service)
// or ADD (add a service the payer doesn't have). Each line is approved or rejected as a whole,
// then the batch is finalized, which applies approved lines and notifies the provider.
import ApiService from "@/service/ApiService";

const api = new ApiService();
const basePath = "/claimconnect/price-negotiation";

/** Paged requests of a contract. query: { page (1-based), limit } */
export function getChangeRequests(contractUuid, query = {}) {
  return api.addAuthenticationHeader().get(`${basePath}/batch/${contractUuid}`, { params: query });
}

/** Paged lines of one request. query: { page (1-based), limit } */
export function getChangeRequestLines(batchUuid, query = {}) {
  return api.addAuthenticationHeader().get(`${basePath}/batch/${batchUuid}/items`, { params: query });
}

/**
 * Approve or reject one line.
 * body: { status: "APPROVED" | "REJECTED", rejectionReason?, approvedEffectiveDate? (ISO instant) }
 * Returns the updated line.
 */
export function reviewChangeLine(itemUuid, body) {
  return api.addAuthenticationHeader().put(`${basePath}/item/${itemUuid}/review`, body);
}

/**
 * The same decision for many lines of one request (all or nothing).
 * body: { itemUuids: [...], status: "APPROVED" | "REJECTED", rejectionReason?, approvedEffectiveDate? }
 * Returns the updated lines.
 */
export function reviewChangeLines(batchUuid, body) {
  return api.addAuthenticationHeader().put(`${basePath}/batch/${batchUuid}/review`, body);
}

/** Apply approved lines and send all decisions to the provider. Only allowed when no line is pending. */
export function finalizeChangeRequest(batchUuid) {
  return api.addAuthenticationHeader().post(`${basePath}/batch/${batchUuid}/finalize`, {});
}

/** Requests waiting for review across all contracts, oldest first. query: { page (1-based), limit } */
export function getPendingChangeRequests(query = {}) {
  return api.addAuthenticationHeader().get(`${basePath}/pending`, { params: query });
}

/**
 * { total, byContract: { contractUuid: n }, byContractStatus: { ACTIVE: n, ... } } of requests waiting for review.
 * Polled in the background for the menu badges, so it goes straight to axios: a failure must not pop an error
 * toast every few minutes. Resolves to the summary, or null when it could not be read.
 */
export async function getPendingChangeRequestSummary() {
  try {
    const res = await api.addAuthenticationHeader().api.get(`${basePath}/pending/summary`);
    return res?.data ?? null;
  } catch {
    return null;
  }
}
