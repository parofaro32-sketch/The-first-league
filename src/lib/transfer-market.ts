export {
  STARTING_BUDGET,
  MIN_WAGE,
  MIN_SIGNING_BONUS,
  MIN_GUARANTEED_MATCHES,
  MAX_GUARANTEED_MATCHES,
  MIN_CONTRACT_LENGTH,
  MAX_CONTRACT_LENGTH,
  SQUAD_ROLES,
  isSquadRole,
  squadRoleLabel,
  formatEuro,
  derivePotential,
  expectedWeeklyWage,
  evaluateContractOffer,
} from './contract-engine';

export type { SquadRole, ContractEvaluationInput, ContractEvaluationResult, ContractCounterOffer, ContractDecision } from './contract-engine';
