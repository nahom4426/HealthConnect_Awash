import ApiService from "@/service/ApiService";

const api = new ApiService();

/**
 * Get Provider Credit Services Report
 * @param {Object} query - Query parameters (institutionUuid, providerUuid, fromDate, toDate)
 */
export function getProviderCreditServicesReport(query = {}) {
  return api.addAuthenticationHeader().get('/claimconnect/reports/provider-credit-services', {
    params: query,
  }).then(response => {
    return response.data || response;
  });
}

/**
 * Get all available dynamic reports list
 * @param {Object} params - Query parameters (e.g. { standaloneOnly: true })
 */
export function getReportsList(params = {}) {
  return api.addAuthenticationHeader().get('/claimconnect/reports', { params }).then(response => {
    return response.data || response;
  });
}

/**
 * Execute a dynamic report by UUID
 * @param {string} reportUuid - The report UUID
 * @param {Object} params - Report parameters (key-value map)
 * @param {number} page - Page number (0-indexed)
 * @param {number} pageSize - Page size (the backend caps it at 500 unless exportAll)
 * @param {boolean} exportAll - Export: the backend allows up to 100,000 rows in one page
 */
export function executeReport(reportUuid, params = {}, page = 0, pageSize = 20, exportAll = false) {
  return api.addAuthenticationHeader().post(
    `/claimconnect/reports/${reportUuid}/execute`,
    { params, page, pageSize, exportAll }
  ).then(response => {
    return response.data || response;
  });
}
