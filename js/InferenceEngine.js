/**
 * InferenceEngine.js — custom backward-chaining expert system.
 *
 *  - IF-THEN rules and policy parameters are DATA (kb.json, regulations.json); no policy lives here.
 *  - Backward chaining: to prove a goal fact the engine finds every rule that concludes it,
 *    recursively proves each condition's fact, and fires the rules whose conditions hold.
 *  - Certainty factors (MYCIN style): CF(conclusion) = CF(rule) × min(CF(conditions));
 *    several rules for the same value combine with combineCF().
 *  - A rule with negative CF on a boolean conclusion is evidence AGAINST it (converted to the opposite value).
 *  - Conflict resolution when rules give different values for one fact: strategy list from the
 *    rule's conflictGroup (priority → specificity → certainty) with a tie margin; ties stay UNCERTAIN.
 *  - Facts nobody supplied become "missing facts" (clarifying questions). Undefined policy
 *    parameters become "policy gaps". Neither is ever guessed.
 */

export const CF_THRESHOLD = 0.2;      // a fact with CF ≤ this is too weak to satisfy a condition
export const CONFLICT_DISCOUNT = 0.25; // winner CF is reduced by this × strongest losing CF
const DEFAULT_STRATEGY = ['priority', 'specificity', 'certainty'];
const DEFAULT_TIE_MARGIN = 0.05;

export const clampCF = (x) => Math.max(-1, Math.min(1, x));

/** MYCIN certainty-factor combination for two pieces of evidence about the same hypothesis. */
export function combineCF(a, b) {
  if (a >= 0 && b >= 0) return a + b * (1 - a);
  if (a <= 0 && b <= 0) return a + b * (1 + a);
  return (a + b) / Math.max(1e-9, 1 - Math.min(Math.abs(a), Math.abs(b)));
}

const looseEqual = (a, b) => a === b || (a !== undefined && b !== undefined && String(a) === String(b));

/** Returns true/false, or null when the comparison is not possible. */
export function compareValues(op, actual, expected) {
  switch (op) {
    case '==': return looseEqual(actual, expected);
    case '!=': return !looseEqual(actual, expected);
    case 'in': return Array.isArray(expected) ? expected.some((v) => looseEqual(v, actual)) : null;
    case 'notin': return Array.isArray(expected) ? !expected.some((v) => looseEqual(v, actual)) : null;
    case '<': case '<=': case '>': case '>=': {
      const a = Number(actual);
      const b = Number(expected);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
      return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
    }
    default: return null;
  }
}

function normaliseInput(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'object' && !Array.isArray(raw) && 'value' in raw) {
    if (raw.value === undefined || raw.value === null || Number.isNaN(raw.value)) return null;
    return { value: raw.value, cf: clampCF(raw.cf ?? raw.certainty ?? 1), source: raw.source || 'input', evidence: raw.evidence ?? null };
  }
  if (typeof raw === 'number' && Number.isNaN(raw)) return null;
  return { value: raw, cf: 1, source: 'input', evidence: null };
}

function summariseRule(record) {
  return {
    id: record.rule.id,
    name: record.rule.name,
    category: record.rule.category,
    priority: record.rule.priority,
    conflictGroup: record.rule.conflictGroup,
    policyRef: record.rule.policyRef,
    illustrative: record.rule.illustrative,
    ruleCf: record.rule.cf,
    effectiveCf: Math.round((record.effectiveCf ?? 0) * 1000) / 1000,
    then: record.rule.then,
    conclusion: record.conclusion || { fact: record.rule.then.fact, value: record.rule.then.value, cf: Math.abs(record.effectiveCf ?? 0) },
    status: record.overridden ? 'overridden' : record.status,
    conditions: record.conditions.map((c) => ({ fact: c.fact, op: c.op, expected: c.expected, expectedRef: c.expectedRef, actual: c.actual, actualCf: c.actualCf, satisfied: c.truth === true, reason: c.reason })),
  };
}

class InferenceSession {
  constructor(engine, inputFacts) {
    this.engine = engine;
    this.inputs = new Map();
    this.derived = new Map();
    this.evaluations = new Map();
    this.stack = new Set();
    this.trace = [];
    this.conflicts = [];
    this.usedInputs = new Set();
    for (const [name, raw] of Object.entries(inputFacts || {})) {
      const fact = normaliseInput(raw);
      if (fact) this.inputs.set(name, fact);
    }
  }

  log(type, data = {}) { this.trace.push({ step: this.trace.length + 1, type, ...data }); }

  blankStatus(name) {
    return { name, status: 'unknown', value: undefined, cf: 0, source: 'derived', missing: new Set(), missingCounts: new Map(), policyGaps: new Set(), supportingRuleIds: [], overriddenRuleIds: [], firedRuleIds: [], pendingRuleIds: [], provisionalRuleIds: [], conflict: null };
  }

  /** Backward chaining entry point: establish the value of one fact. */
  prove(name) {
    if (this.inputs.has(name)) {
      const f = this.inputs.get(name);
      this.usedInputs.add(name);
      return { ...this.blankStatus(name), status: 'known', value: f.value, cf: f.cf, source: f.source, evidence: f.evidence };
    }
    if (this.derived.has(name)) return this.derived.get(name);
    if (this.stack.has(name)) { this.log('cycle', { fact: name }); return this.blankStatus(name); }
    const rules = this.engine.rulesByConclusion.get(name) || [];
    if (!rules.length) {
      const status = this.blankStatus(name);
      status.missing.add(name);
      status.missingCounts.set(name, 1);
      this.log('missing-fact', { fact: name });
      this.derived.set(name, status);
      return status;
    }
    this.stack.add(name);
    this.log('goal', { fact: name, candidateRules: rules.map((r) => r.id) });
    const evaluations = rules.map((rule) => this.evaluateRule(rule));
    this.stack.delete(name);
    const status = this.aggregate(name, evaluations);
    this.derived.set(name, status);
    return status;
  }

  evaluateRule(rule) {
    if (this.evaluations.has(rule.id)) return this.evaluations.get(rule.id);
    const record = { rule, status: 'pending', conditions: [], missing: new Set(), policyGaps: new Set(), effectiveCf: 0, overridden: false, conclusion: null, failedCondition: null };
    this.evaluations.set(rule.id, record);
    let minCf = 1;
    let anyUnknown = false;
    for (const condition of rule.if) {
      const result = this.evaluateCondition(condition);
      record.conditions.push(result);
      if (result.truth === false) { record.status = 'failed'; record.failedCondition = result; break; }
      if (result.truth === null) {
        anyUnknown = true;
        result.missing.forEach((m) => record.missing.add(m));
        result.policyGaps.forEach((g) => record.policyGaps.add(g));
      } else minCf = Math.min(minCf, result.actualCf ?? 1);
    }
    if (record.status === 'failed') {
      record.missing.clear();
      record.policyGaps.clear();
      this.log('rule-failed', { ruleId: rule.id, condition: `${record.failedCondition.fact} ${record.failedCondition.op} ${record.failedCondition.expected}`, actual: record.failedCondition.actual });
    } else if (anyUnknown) {
      this.log('rule-pending', { ruleId: rule.id, missing: [...record.missing], policyGaps: [...record.policyGaps] });
    } else {
      record.status = 'fired';
      record.effectiveCf = clampCF(rule.cf * minCf);
      this.log('rule-fired', { ruleId: rule.id, then: rule.then, effectiveCf: record.effectiveCf });
    }
    return record;
  }

  evaluateCondition(condition) {
    const { fact, op } = condition;
    const operand = this.engine.resolveOperand(condition.value);
    const result = { fact, op, expected: operand.value, expectedRef: operand.param, actual: undefined, actualCf: null, truth: null, reason: null, missing: new Set(), policyGaps: new Set() };
    if (operand.param && operand.value === undefined) {
      result.policyGaps.add(operand.param);
      result.reason = 'policy-parameter-undefined';
      return result;
    }
    const status = this.prove(fact);
    status.missing.forEach((m) => result.missing.add(m));
    status.policyGaps.forEach((g) => result.policyGaps.add(g));
    if (status.status === 'unknown' || status.status === 'uncertain') { result.reason = status.status === 'uncertain' ? 'conflicting-evidence' : 'fact-unknown'; return result; }
    if (status.status === 'unestablished') { result.truth = false; result.reason = 'fact-not-established'; return result; }
    result.actual = status.value;
    result.actualCf = status.cf;
    if (status.cf <= CF_THRESHOLD) { result.reason = 'certainty-too-low'; return result; }
    result.truth = compareValues(op, status.value, operand.value);
    if (result.truth === null) result.reason = 'not-comparable';
    return result;
  }

  /** Combine fired rules into candidate values, resolve conflicts, and detect provisional outcomes. */
  aggregate(name, evaluations) {
    const status = this.blankStatus(name);
    const fired = evaluations.filter((e) => e.status === 'fired');
    const pending = evaluations.filter((e) => e.status === 'pending');
    const accumulate = (records) => records.forEach((r) => {
      r.missing.forEach((m) => { status.missing.add(m); status.missingCounts.set(m, (status.missingCounts.get(m) || 0) + 1); });
      r.policyGaps.forEach((g) => status.policyGaps.add(g));
      status.pendingRuleIds.push(r.rule.id);
    });

    const candidates = new Map();
    for (const record of fired) {
      let value = record.rule.then.value;
      let cf = record.effectiveCf;
      if (cf < 0 && typeof value === 'boolean') { value = !value; cf = -cf; }
      record.conclusion = { fact: name, value, cf: Math.round(cf * 1000) / 1000 };
      const key = JSON.stringify(value);
      if (!candidates.has(key)) candidates.set(key, { key, value, pos: 0, neg: 0, records: [], maxPriority: -Infinity, maxSpecificity: 0 });
      const c = candidates.get(key);
      if (cf >= 0) c.pos = combineCF(c.pos, cf); else c.neg = combineCF(c.neg, -cf);
      c.records.push(record);
      c.maxPriority = Math.max(c.maxPriority, record.rule.priority);
      c.maxSpecificity = Math.max(c.maxSpecificity, record.rule.specificity);
    }
    const live = [...candidates.values()]
      .map((c) => ({ ...c, cf: c.pos > 0 && c.neg > 0 ? (c.pos - c.neg) / Math.max(1e-9, 1 - Math.min(c.pos, c.neg)) : c.pos > 0 ? c.pos : -c.neg }))
      .filter((c) => c.cf > 0);
    status.firedRuleIds = fired.map((r) => r.rule.id);

    if (!live.length) {
      accumulate(pending);
      status.status = pending.length ? (status.missing.size || status.policyGaps.size ? 'unknown' : 'uncertain') : 'unestablished';
      this.log('decision', { fact: name, status: status.status });
      return status;
    }

    let winner = live[0];
    let loserCf = 0;
    if (live.length > 1) {
      const conflict = this.resolveConflict(name, live);
      status.conflict = conflict;
      this.conflicts.push(conflict);
      if (conflict.winnerKey === null) {
        status.status = 'uncertain';
        this.log('conflict-unresolved', { fact: name, candidates: conflict.candidates.map((c) => c.value) });
        return status;
      }
      winner = live.find((c) => c.key === conflict.winnerKey);
      const losers = live.filter((c) => c !== winner);
      loserCf = Math.max(...losers.map((c) => c.cf));
      losers.forEach((c) => c.records.forEach((r) => { r.overridden = true; status.overriddenRuleIds.push(r.rule.id); }));
      this.log('conflict-resolved', { fact: name, winner: winner.value, decidedBy: conflict.decidedBy });
    }
    status.value = winner.value;
    status.cf = clampCF(winner.cf * (1 - CONFLICT_DISCOUNT * loserCf));
    status.supportingRuleIds = winner.records.map((r) => r.rule.id);

    const threats = pending.filter((p) => {
      let v = p.rule.then.value;
      if (p.rule.cf < 0 && typeof v === 'boolean') v = !v;
      return JSON.stringify(v) !== winner.key && p.rule.priority >= winner.maxPriority;
    });
    if (threats.length) {
      accumulate(threats);
      status.provisionalRuleIds = threats.map((t) => t.rule.id);
      status.status = 'provisional';
    } else status.status = 'decided';
    this.log('decision', { fact: name, status: status.status, value: status.value, cf: Math.round(status.cf * 1000) / 1000 });
    return status;
  }

  resolveConflict(name, candidates) {
    const groupId = candidates.flatMap((c) => c.records).map((r) => r.rule.conflictGroup).find(Boolean) || null;
    const group = (groupId && this.engine.conflictGroups[groupId]) || {};
    const strategy = Array.isArray(group.strategy) && group.strategy.length ? group.strategy : DEFAULT_STRATEGY;
    const tieMargin = typeof group.tieMargin === 'number' ? group.tieMargin : DEFAULT_TIE_MARGIN;
    const metric = { priority: (c) => c.maxPriority, specificity: (c) => c.maxSpecificity, certainty: (c) => c.cf };
    let remaining = candidates;
    let decidedBy = null;
    for (const criterion of strategy) {
      if (!metric[criterion]) continue;
      const best = Math.max(...remaining.map(metric[criterion]));
      const tolerance = criterion === 'certainty' ? tieMargin : 0;
      const kept = remaining.filter((c) => best - metric[criterion](c) <= tolerance && (tolerance === 0 || best - metric[criterion](c) < tolerance));
      if (kept.length === 1) { remaining = kept; decidedBy = criterion; break; }
      remaining = kept;
    }
    const resolved = remaining.length === 1;
    return {
      fact: name,
      group: groupId,
      groupDescription: group.description || null,
      policyRef: group.policyRef || null,
      strategy,
      tieMargin,
      candidates: candidates.map((c) => ({ value: c.value, cf: Math.round(c.cf * 1000) / 1000, maxPriority: c.maxPriority, maxSpecificity: c.maxSpecificity, ruleIds: c.records.map((r) => r.rule.id) })),
      winner: resolved ? remaining[0].value : null,
      winnerKey: resolved ? remaining[0].key : null,
      decidedBy: resolved ? decidedBy : 'tie',
    };
  }

  buildChain(status) {
    const chain = [];
    const seen = new Set();
    const visit = (st) => {
      for (const id of st.supportingRuleIds || []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const record = this.evaluations.get(id);
        for (const c of record.conditions) {
          const dependency = this.derived.get(c.fact);
          if (dependency?.supportingRuleIds?.length) visit(dependency);
        }
        chain.push(record);
      }
    };
    visit(status);
    return chain.map((record, i) => ({ order: i + 1, ...summariseRule(record) }));
  }

  buildResult(goalFact, status) {
    const engine = this.engine;
    const records = [...this.evaluations.values()];
    const missingFacts = [...status.missingCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([fact, count]) => {
        const def = engine.factDefinitions[fact] || {};
        return { fact, label: def.label || fact, question: def.question || `Please provide: ${def.label || fact}`, type: def.type || 'unknown', count };
      });
    const memory = {};
    this.inputs.forEach((f, name) => { memory[name] = { value: f.value, cf: f.cf, source: f.source }; });
    this.derived.forEach((s, name) => { if (s.value !== undefined) memory[name] = { value: s.value, cf: Math.round(s.cf * 1000) / 1000, source: 'derived', status: s.status }; });
    return {
      goalFact,
      status: status.status,
      value: status.value,
      certainty: Math.round(status.cf * 1000) / 1000,
      winningRules: (status.supportingRuleIds || []).map((id) => summariseRule(this.evaluations.get(id))),
      matchedRules: records.filter((r) => r.status === 'fired').map(summariseRule),
      ruleChain: this.buildChain(status),
      rejectedRules: records.filter((r) => r.status === 'failed').map((r) => ({ id: r.rule.id, name: r.rule.name, policyRef: r.rule.policyRef, failedCondition: { fact: r.failedCondition.fact, op: r.failedCondition.op, expected: r.failedCondition.expected, expectedRef: r.failedCondition.expectedRef, actual: r.failedCondition.actual, reason: r.failedCondition.reason } })),
      pendingRules: records.filter((r) => r.status === 'pending').map((r) => ({ id: r.rule.id, name: r.rule.name, priority: r.rule.priority, missing: [...r.missing], policyGaps: [...r.policyGaps] })),
      provisionalRuleIds: status.provisionalRuleIds,
      conflicts: this.conflicts,
      missingFacts,
      unknownPolicies: [...status.policyGaps],
      workingMemory: memory,
      usedInputs: [...this.usedInputs],
      trace: this.trace,
    };
  }
}

export class InferenceEngine {
  /**
   * @param {object} kb           parsed knowledge/kb.json
   * @param {object} regulations  parsed knowledge/regulations.json (policy parameters)
   */
  constructor(kb = {}, regulations = {}) {
    this.warnings = [];
    this.meta = kb?.meta || {};
    this.goals = kb?.goals || {};
    this.valueLabels = kb?.valueLabels || {};
    this.conflictGroups = kb?.conflictGroups || {};
    this.factDefinitions = kb?.factDefinitions || {};
    this.parameters = regulations?.parameters || {};
    if (!Array.isArray(kb?.rules) || !kb.rules.length) this.warnings.push('kb.json has no rules: the inference engine cannot reason.');
    this.rules = [];
    this.rulesById = new Map();
    this.rulesByConclusion = new Map();
    for (const raw of Array.isArray(kb?.rules) ? kb.rules : []) {
      const rule = this._normaliseRule(raw);
      if (!rule) continue;
      this.rules.push(rule);
      this.rulesById.set(rule.id, rule);
      if (!this.rulesByConclusion.has(rule.then.fact)) this.rulesByConclusion.set(rule.then.fact, []);
      this.rulesByConclusion.get(rule.then.fact).push(rule);
    }
    this.validationReport = this.validate();
    this.warnings.push(...this.validationReport.errors, ...this.validationReport.warnings);
  }

  _normaliseRule(raw) {
    if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.if) || !raw.then || typeof raw.then.fact !== 'string') {
      this.warnings.push(`Skipped invalid rule: ${JSON.stringify(raw)?.slice(0, 80)}`);
      return null;
    }
    return {
      id: raw.id,
      name: raw.name || raw.id,
      category: raw.category || 'general',
      if: raw.if,
      then: raw.then,
      cf: typeof raw.cf === 'number' ? clampCF(raw.cf) : 0.5,
      priority: typeof raw.priority === 'number' ? raw.priority : 50,
      conflictGroup: raw.conflictGroup ?? null,
      policyRef: raw.policyRef ?? null,
      specificity: raw.if.length,
      illustrative: (raw.status ?? this.meta.defaultRuleStatus ?? 'illustrative') === 'illustrative',
    };
  }

  getParameter(name) {
    const p = this.parameters[name];
    return p && p.value !== undefined ? p.value : undefined;
  }

  resolveOperand(value) {
    if (typeof value === 'string' && value.startsWith('$param.')) {
      const param = value.slice(7);
      return { value: this.getParameter(param), param };
    }
    return { value, param: null };
  }

  getRule(id) { return this.rulesById.get(id) || null; }
  getRules() { return [...this.rules]; }

  /** Static consistency checks over the knowledge base. */
  validate() {
    const errors = [];
    const warnings = [];
    const ids = new Set();
    for (const rule of this.rules) {
      if (ids.has(rule.id)) errors.push(`Duplicate rule id ${rule.id}.`);
      ids.add(rule.id);
      if (Math.abs(rule.cf) > 1) errors.push(`${rule.id}: certainty factor outside [-1,1].`);
      if (rule.conflictGroup && !this.conflictGroups[rule.conflictGroup]) warnings.push(`${rule.id}: unknown conflict group ${rule.conflictGroup}.`);
      const facts = [...rule.if.map((c) => c.fact), rule.then.fact];
      facts.forEach((f) => { if (Object.keys(this.factDefinitions).length && !this.factDefinitions[f]) warnings.push(`${rule.id}: fact "${f}" has no factDefinition.`); });
      rule.if.forEach((c) => {
        if (typeof c.value === 'string' && c.value.startsWith('$param.') && this.getParameter(c.value.slice(7)) === undefined) warnings.push(`${rule.id}: policy parameter ${c.value} is not defined.`);
      });
    }
    return { errors, warnings };
  }

  /**
   * Backward-chain towards goalFact.
   * @param {string} goalFact    e.g. "registration_eligible"
   * @param {object} inputFacts  { factName: value | {value, cf, source, evidence} }
   */
  infer(goalFact, inputFacts = {}) {
    const session = new InferenceSession(this, inputFacts);
    const status = session.prove(goalFact);
    return session.buildResult(goalFact, status);
  }
}