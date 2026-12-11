/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { PipelineStageName } from '../database/types.ts';
import type {
  IPipelineStageHandler,
  PipelineContext,
  PublishingGateStageOutput,
  StageExecutionResult,
} from './contracts.ts';
import { PublishingGate } from '../publishing-gate/publishing-gate.ts';
import type { ListingEvidence, PublishingEvaluationTarget } from '../publishing-gate/types.ts';

/**
 * Listing-row evidence carried by the DOCUMENT job (metadata.notice, set at discovery).
 * Registry adapters store listingAdvtNo / listingClosingDate(+Kind); BPSC/BSSC store advtNo.
 */
export function listingEvidenceFromContext(context: PipelineContext): ListingEvidence | null {
  const notice = context.metadata?.notice as
    | { rawMetadata?: Record<string, unknown>; metadata?: Record<string, unknown>; notificationNumber?: string; category?: string }
    | undefined;
  if (!notice || typeof notice !== 'object') return null;
  const meta = (notice.rawMetadata ?? notice.metadata ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const evidence: ListingEvidence = {
    advertisementNumber: str(meta.listingAdvtNo) ?? str(meta.advtNo) ?? str(notice.notificationNumber),
    closingDate: str(meta.listingClosingDate),
    closingDateKind: str(meta.listingClosingDateKind),
    category: str(notice.category),
    listingUrl: str(meta.listingUrl),
  };
  return evidence.advertisementNumber || evidence.closingDate ? evidence : null;
}

export interface PublishingGateInput {
  recruitmentId?: string;
  target?: PublishingEvaluationTarget;
}

export class PublishingGateStageHandler
  implements IPipelineStageHandler<PublishingGateInput, PublishingGateStageOutput>
{
  readonly stageName: PipelineStageName = 'PUBLISHING_GATE';

  async execute(
    input: PublishingGateInput,
    context: PipelineContext
  ): Promise<StageExecutionResult<PublishingGateStageOutput>> {
    const recruitmentId =
      input?.recruitmentId ||
      input?.target?.recruitmentId ||
      (typeof context.metadata.recruitmentId === 'string'
        ? context.metadata.recruitmentId
        : undefined);

    if (!input?.target && !recruitmentId) {
      return {
        success: false,
        errorCode: 'INVALID_INPUT',
        errorMessage: 'recruitmentId or target evaluation payload is required for PUBLISHING_GATE stage',
      };
    }

    try {
      const target = input?.target || recruitmentId!;
      const result = await PublishingGate.evaluate(target, { listing: listingEvidenceFromContext(context) });
      const output: PublishingGateStageOutput = {
        ...result,
        publishingGateResult: result,
        recruitmentId,
      };

      const persistMetadata = {
        recruitmentId,
        publishingGateDecision: result.allowed ? 'ALLOWED' : 'BLOCKED',
        publishingGateState: result.state,
      };

      if (result.allowed) {
        return {
          success: true,
          output,
          persistMetadata,
          auditDetails: {
            decision: 'ALLOWED',
            state: result.state,
            validation_version: result.validation_version,
          },
        };
      }

      return {
        success: false,
        errorCode: 'PUBLISHING_GATE_BLOCKED',
        errorMessage: `Publishing Gate blocked recruitment: ${result.critical_failures.join(', ')}`,
        output,
        persistMetadata,
        auditDetails: {
          decision: 'BLOCKED',
          state: result.state,
          critical_failures: result.critical_failures,
          reasons: result.reasons,
        },
      };
    } catch (err) {
      return {
        success: false,
        errorCode: 'GATE_EVALUATION_ERROR',
        errorMessage: (err as Error).message,
      };
    }
  }
}
