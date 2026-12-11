/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ISourceAdapter, Jurisdiction } from './source-adapter.interface.ts';
import { SscSourceAdapter } from './central/ssc.adapter.ts';
import { UpscSourceAdapter } from './central/upsc.adapter.ts';
import { RrbSourceAdapter } from './central/rrb.adapter.ts';
import { BpscSourceAdapter } from './bihar/bpsc.adapter.ts';
import { BsscSourceAdapter } from './bihar/bssc.adapter.ts';
import { UppscSourceAdapter } from './up/uppsc.adapter.ts';
import { UpssscSourceAdapter } from './up/upsssc.adapter.ts';
import { ConfigDrivenSourceAdapter } from './generic/config-driven.adapter.ts';
import { getBiharSources, type RegistrySource } from '../../sources/bihar-registry.ts';

/** Custom adapter classes a registry entry may name with `adapter: "custom:<ClassName>"`. */
const CUSTOM_ADAPTERS: Record<string, () => ISourceAdapter> = {
  BpscSourceAdapter: () => new BpscSourceAdapter(),
  BsscSourceAdapter: () => new BsscSourceAdapter(),
};

export function createAdapterForRegistryEntry(entry: RegistrySource): ISourceAdapter {
  if (entry.adapter.startsWith('custom:')) {
    const factory = CUSTOM_ADAPTERS[entry.adapter.slice('custom:'.length)];
    if (!factory) throw new Error(`Registry source ${entry.id} names unknown adapter ${entry.adapter}`);
    const adapter = factory();
    if (adapter.sourceId !== entry.id) {
      throw new Error(`Registry source ${entry.id} mapped to adapter for ${adapter.sourceId}`);
    }
    return adapter;
  }
  return new ConfigDrivenSourceAdapter(entry);
}

export class SourceAdapterRegistry {
  private adapters = new Map<string, ISourceAdapter>();

  constructor() {
    // Canonical order (central, BPSC/BSSC, UP, then the rest of Bihar) keeps reports stable.
    // Bihar: every source comes from the data-driven registry (custom BPSC/BSSC classes included).
    const biharEntries = getBiharSources();
    this.register(new SscSourceAdapter());
    this.register(new UpscSourceAdapter());
    this.register(new RrbSourceAdapter());
    for (const entry of biharEntries.filter((e) => e.adapter.startsWith('custom:'))) {
      this.register(createAdapterForRegistryEntry(entry));
    }
    this.register(new UppscSourceAdapter());
    this.register(new UpssscSourceAdapter());
    for (const entry of biharEntries.filter((e) => !e.adapter.startsWith('custom:'))) {
      this.register(createAdapterForRegistryEntry(entry));
    }
  }

  register(adapter: ISourceAdapter): void {
    this.adapters.set(adapter.sourceId, adapter);
  }

  unregister(sourceId: string): boolean {
    return this.adapters.delete(sourceId);
  }

  get(sourceId: string): ISourceAdapter | undefined {
    return this.adapters.get(sourceId);
  }

  getAll(): ISourceAdapter[] {
    return Array.from(this.adapters.values());
  }

  getByJurisdiction(jurisdiction: Jurisdiction): ISourceAdapter[] {
    return this.getAll().filter((a) => a.jurisdiction === jurisdiction);
  }
}

export const sourceRegistry = new SourceAdapterRegistry();
