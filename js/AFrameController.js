/**
 * AFrameController.js — optional A-Frame helper. It does not import the advisor or inference engine;
 * it only consumes the `visualizationData` / result objects returned by AcademicAdvisor.
 *
 * Teammate's scene convention (configurable):
 *   course node entity : <a-entity data-course="COM 316" course-node="code: COM 316"> ... </a-entity>
 *   edge entity (opt.) : <a-entity data-edge="COM 211>COM 316"></a-entity>
 *   HUD text entity    : <a-entity id="xai-hud" text="..."></a-entity>
 */

export const STATUS_COLORS = {
  target: '#1e88e5', completed: '#2e7d32', missing: '#c62828', unknown: '#f9a825', neutral: '#607d8b',
  eligible: '#2e7d32', ineligible: '#c62828', uncertain: '#f9a825', information: '#1565c0', edge: '#90a4ae', edgeActive: '#ffee58',
};

const hasAFrame = () => typeof AFRAME !== 'undefined';

/** Registers course-node and eligibility-badge components (safe to call more than once). */
export function registerUniGuideComponents() {
  if (!hasAFrame()) return false;
  if (!AFRAME.components['course-node']) {
    AFRAME.registerComponent('course-node', {
      schema: { code: { type: 'string', default: '' }, status: { type: 'string', default: 'neutral' }, label: { type: 'string', default: '' } },
      update(oldData) {
        const color = STATUS_COLORS[this.data.status] || STATUS_COLORS.neutral;
        this.el.setAttribute('material', 'color', color);
        this.el.setAttribute('material', 'emissive', color);
        this.el.setAttribute('material', 'emissiveIntensity', this.data.status === 'neutral' ? 0 : 0.35);
        const scale = this.data.status === 'target' ? 1.25 : 1;
        this.el.setAttribute('scale', `${scale} ${scale} ${scale}`);
        if (oldData.status !== undefined && oldData.status !== this.data.status) this.el.emit('course-status-changed', { code: this.data.code, status: this.data.status });
      },
    });
  }
  if (!AFRAME.components['eligibility-badge']) {
    AFRAME.registerComponent('eligibility-badge', {
      schema: { status: { type: 'string', default: 'information' }, text: { type: 'string', default: '' } },
      update() {
        const color = STATUS_COLORS[this.data.status] || STATUS_COLORS.uncertain;
        this.el.setAttribute('material', 'color', color);
        this.el.setAttribute('text', { value: this.data.text || this.data.status.toUpperCase(), align: 'center', color: '#ffffff', width: 3 });
      },
    });
  }
  return true;
}

export class AFrameController {
  /**
   * @param {object} [options]
   * @param {Element} [options.scene]             defaults to document.querySelector('a-scene')
   * @param {(code:string)=>string} [options.courseSelector]
   * @param {(from:string,to:string)=>string} [options.edgeSelector]
   */
  constructor(options = {}) {
    this.scene = options.scene || (typeof document !== 'undefined' ? document.querySelector('a-scene') : null);
    this.courseSelector = options.courseSelector || ((code) => `[data-course="${code}"]`);
    this.edgeSelector = options.edgeSelector || ((from, to) => `[data-edge="${from}>${to}"]`);
    this.lineEntities = [];
    this.timers = [];
    registerUniGuideComponents();
  }

  findCourse(code) { return this.scene ? this.scene.querySelector(this.courseSelector(code)) : null; }

  setCourseStatus(code, status) {
    const el = this.findCourse(code);
    if (!el) return false;
    if (el.hasAttribute('course-node')) el.setAttribute('course-node', 'status', status);
    else el.setAttribute('material', 'color', STATUS_COLORS[status] || STATUS_COLORS.neutral);
    return true;
  }

  /** Colour every node of a prerequisite chain from result.visualizationData.nodeStatuses. */
  highlightPrerequisiteChain(visualizationData = {}) {
    const statuses = visualizationData.nodeStatuses || {};
    const missingNodes = [];
    Object.entries(statuses).forEach(([code, status]) => { if (!this.setCourseStatus(code, status)) missingNodes.push(code); });
    (visualizationData.highlightEdges || []).forEach(({ from, to }) => this._highlightEdge(from, to));
    return { highlighted: Object.keys(statuses).length - missingNodes.length, missingNodes };
  }

  /** Light the chain one node at a time (leaf prerequisites first). */
  animateChain(visualizationData = {}, delayMs = 350) {
    this.clearTimers();
    const entries = Object.entries(visualizationData.nodeStatuses || {}).reverse();
    entries.forEach(([code, status], i) => this.timers.push(setTimeout(() => this.setCourseStatus(code, status), i * delayMs)));
    return entries.length;
  }

  _highlightEdge(from, to) {
    const el = this.scene?.querySelector(this.edgeSelector(from, to));
    if (el) { el.setAttribute('material', 'color', STATUS_COLORS.edgeActive); return; }
    const a = this.findCourse(from);
    const b = this.findCourse(to);
    if (!a || !b || !hasAFrame()) return;
    const start = new AFRAME.THREE.Vector3();
    const end = new AFRAME.THREE.Vector3();
    a.object3D.getWorldPosition(start);
    b.object3D.getWorldPosition(end);
    const line = document.createElement('a-entity');
    line.setAttribute('line', `start: ${start.x} ${start.y} ${start.z}; end: ${end.x} ${end.y} ${end.z}; color: ${STATUS_COLORS.edgeActive}`);
    this.scene.appendChild(line);
    this.lineEntities.push(line);
  }

  /** Show the eligibility decision on a badge entity (an <a-entity eligibility-badge>). */
  showEligibility(result, badgeSelector = '[eligibility-badge]') {
    const badge = this.scene?.querySelector(badgeSelector);
    const status = result?.decisionStatus || 'uncertain';
    const text = { eligible: 'ELIGIBLE', ineligible: 'NOT ELIGIBLE', uncertain: 'UNCERTAIN', information: 'INFO' }[status];
    if (badge) badge.setAttribute('eligibility-badge', { status, text });
    const target = result?.visualizationData?.targetCourse;
    if (target && status !== 'information') this.setCourseStatus(target, status);
    return Boolean(badge);
  }

  formatHudText(result) {
    if (!result) return '';
    const lines = [`INTENT: ${result.intent} | ${result.decisionStatus.toUpperCase()}`, `CONFIDENCE ${result.confidence}  CF ${result.certaintyFactor}`];
    const tokens = result.visualizationData?.tokens || [];
    if (tokens.length) lines.push('TOKENS: ' + tokens.map((t) => `${t.text}/${t.pos}${t.negated ? '(NEG)' : ''}`).join(' '));
    const entities = result.visualizationData?.entities || [];
    if (entities.length) lines.push('NER: ' + entities.map((e) => `${e.type}=${e.value}`).join(', '));
    if (result.ruleChain?.length) lines.push('RULES: ' + result.ruleChain.map((r) => r.id).join(' → '));
    return lines.join('\n');
  }

  updateHud(entityOrSelector, result) {
    const el = typeof entityOrSelector === 'string' ? this.scene?.querySelector(entityOrSelector) : entityOrSelector;
    if (!el) return false;
    el.setAttribute('text', { value: this.formatHudText(result), color: '#ffffff', width: 4, wrapCount: 48, align: 'left' });
    return true;
  }

  /** Convenience: ask the advisor and update the scene in one call. */
  askAndHighlight(advisor, question, studentProfile, { hudSelector = '#xai-hud', animate = true } = {}) {
    const result = advisor.answerStudentQuestion(question, studentProfile);
    this.clearHighlights();
    if (animate) this.animateChain(result.visualizationData); else this.highlightPrerequisiteChain(result.visualizationData);
    this.showEligibility(result);
    this.updateHud(hudSelector, result);
    return result;
  }

  clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

  clearHighlights() {
    this.clearTimers();
    this.lineEntities.forEach((e) => e.parentNode?.removeChild(e));
    this.lineEntities = [];
    this.scene?.querySelectorAll('[data-course]').forEach((el) => this.setCourseStatus(el.getAttribute('data-course'), 'neutral'));
  }
}