import type { StageType } from './types';

export interface FixedStageDefinition {
  id: string;
  type: StageType;
  name: string;
  sortOrder: number;
}

export const FIXED_STAGE_DEFINITIONS: readonly FixedStageDefinition[] = [
  { id: 'stage-requirements', type: 'requirements', name: '需求阶段', sortOrder: 10 },
  { id: 'stage-development', type: 'development', name: '开发阶段', sortOrder: 20 },
  { id: 'stage-testing', type: 'testing', name: '测试阶段', sortOrder: 30 },
  { id: 'stage-operations', type: 'operations', name: '运维阶段', sortOrder: 40 },
] as const;
