
const ActiveContracts = () => import("@/features/provider_contracts/pages/ActiveContracts.vue");
const ActiveProviderContractIndex = () => import("@/features/provider_contracts/pages/ActiveProviderContractIndex.vue");
const CreateContract = () => import("@/features/provider_contracts/pages/CreateContract.vue");
const EditContract = () => import("@/features/provider_contracts/pages/EditContract.vue");
const ExpiredContract = () => import("@/features/provider_contracts/pages/ExpiredContracts.vue");
const PendingContracts = () => import("@/features/provider_contracts/pages/PendingContracts.vue");
const ProviderContractIndex = () => import("@/features/provider_contracts/pages/ProviderContractIndex.vue");
const SuspendedContracts = () => import("@/features/provider_contracts/pages/SuspendedContracts.vue");
const service = () => import("@/features/provider_contracts/service/pages/sevice.vue");
const AddInstitutionsForContract = () => import("@/features/provider_contracts/pages/AddInstitutionsForContract.vue");
const ChangeRequestDetail = () => import("@/features/provider_contracts/change_requests/pages/ChangeRequestDetail.vue");
const PendingChangeRequests = () => import("@/features/provider_contracts/change_requests/pages/PendingChangeRequests.vue");
export default [
	{
		// Provider change requests waiting for review, across all contracts
		path: '/change_requests',
		name: 'Waiting for Review',
		component: PendingChangeRequests,
		meta: { requiresAuth: true, permissions: ["Active Contract", "Suspended Contract", "Expired Contracts"], title: 'Waiting for Review' },
	},
	{
		path: '/create_contract',
		name: 'Create Contract',
		component: ProviderContractIndex,
		meta: { requiresAuth: true, permissions: ["Create Contract"] },
		children: [
			{
				path: '',
				name: 'Create Contracts', // Adjusted name for clarity
				component: PendingContracts,
			},
			{
				path: 'new', // Removed leading slash
				name: 'Create New Contracts', // Adjusted name for clarity
				component: CreateContract,
			},
			{
				path: 'edit/:id',
				name: 'Edit Contract',
				component: EditContract,
				props: true,
			}
		]
	},
	{
		path: '/active_contract',
		name: 'Active Contract Index', // Changed name to avoid conflict
		component: ActiveProviderContractIndex,
		meta: { requiresAuth: true, permissions: ["Active Contract"] },
		children: [
			{
				path: '',
				name: 'Active Contracts', // Changed name to avoid conflict
				component: ActiveContracts,
			},
			{
				// A provider's change request for this contract; the provider name comes in ?providerName
				path: 'services/:id/:providerUuid/change-requests/:batchUuid',
				name: 'Provider Contract Change Request',
				component: ChangeRequestDetail,
				meta: { title: 'Provider Change Request' },
			},
			{
				path: 'services/:id/:providerUuid/:providerName?',
				name: 'Provider Contract Services',
				component: service,
				props: true,
			},
			{
				path: 'institutions/:payerProviderContractUuid/:contractName',
				name: 'contractInstitutions',
				component: AddInstitutionsForContract,
				props: true,
			}
		]
	},
	{
		path: '/active_contracts',
		name: 'Active Contracts Standalone', // Renamed for clarity
		component: ActiveContracts,
		meta: { requiresAuth: true, permissions: ["Read_provider_contracts", "Read_provider_contract"] },
	},
	{
		path: '/suspended_contracts',
		name: 'Suspended Contracts', // Adjusted name for clarity
		component: SuspendedContracts,
		meta: { requiresAuth: true, permissions: ["Suspended Contract"] },
	},
	{
		path: '/expired_contract',
		name: 'Expired Contract', // Adjusted name for clarity
		component: ExpiredContract,
		meta: { requiresAuth: true, permissions: ["Expired Contracts"] },
	},
	{
		path: '/pending_contracts',
		name: 'Pending Contracts', // Adjusted name for clarity
		component: PendingContracts,
		meta: { requiresAuth: true, permissions: ["Read_provider_contracts", "Read_provider_contract"] },
	}
];