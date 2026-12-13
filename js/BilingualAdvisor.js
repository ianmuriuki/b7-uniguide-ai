const SW_INTENTS = {
  unit_registration: 'ustahiki wa kusajili unit',
  prerequisite_info: 'taarifa za prerequisites',
  prerequisite_guidance: 'mwongozo wa prerequisites na usajili',
  supplementary_exam: 'ustahiki wa mtihani wa supplementary',
  supplementary_guidance: 'mwongozo wa mitihani ya supplementary',
  special_exam: 'ustahiki wa mtihani maalum',
  retake: 'ruhusa ya kurudia unit',
  exam_route_advice: 'ushauri kuhusu hatua za mtihani',
  academic_leave: 'ustahiki wa likizo ya masomo',
  academic_leave_guidance: 'maombi na kurejea baada ya likizo ya masomo',
  credit_transfer: 'ustahiki wa uhamisho wa credits',
  credit_transfer_guidance: 'utaratibu na masharti ya uhamisho wa credits',
  academic_progression: 'maendeleo ya masomo',
  gpa_threshold: 'kiwango cha GPA',
  timeline_semester: 'ratiba ya mihula',
  regulation_lookup: 'kanuni za masomo',
  greeting: 'salamu',
};

const SW_FACTS = {
  gpa: 'GPA yako',
  exam_mark_pct: 'alama yako ya mtihani',
  attempt_number: 'nambari ya jaribio',
  retake_count: 'idadi ya marudio ya unit',
  outstanding_failed_units: 'idadi ya units zilizofeli ambazo bado hazijakamilika',
  consecutive_probation_semesters: 'idadi ya mihula mfululizo ya probation',
  semesters_completed: 'idadi ya mihula iliyokamilika',
  fee_cleared: 'ada imelipwa',
  registration_window_open: 'kipindi cha usajili kiko wazi',
  prerequisite_waiver: 'msamaha wa prerequisite umetolewa',
  prerequisites_met: 'prerequisites zimetimizwa',
  missed_exam: 'mtihani umekosekana',
  valid_reason: 'sababu inakubalika',
  documented_evidence: 'nyaraka za uthibitisho zinapatikana',
  medical_grounds: 'sababu ni ya kiafya',
  days_since_exam: 'siku tangu mtihani',
  leave_reason_valid: 'sababu ya likizo inakubalika',
  leave_duration_semesters: 'muda wa likizo katika mihula',
  source_institution_recognised: 'taasisi inatambulika',
  transcript_provided: 'transcript rasmi imetolewa',
  transfer_grade_pct: 'alama ya unit inayohamishwa',
  course_age_years: 'umri wa unit kwa miaka',
  transfer_credit_pct: 'asilimia ya credits zinazohamishwa',
  courseCode: 'code ya unit',
};

const SW_QUESTIONS = {
  gpa: 'GPA yako ya sasa ni ipi?',
  exam_mark_pct: 'Ulipata alama ngapi kwenye unit?',
  attempt_number: 'Hii ni mara yako ya ngapi kufanya unit hii?',
  retake_count: 'Umeirudia unit hii mara ngapi?',
  outstanding_failed_units: 'Una units ngapi zilizofeli ambazo bado hujazikamilisha?',
  consecutive_probation_semesters: 'Umekuwa kwenye probation kwa mihula mingapi mfululizo?',
  semesters_completed: 'Umekamilisha mihula mingapi?',
  fee_cleared: 'Je, ada ya muhula huu imelipwa?',
  registration_window_open: 'Je, kipindi cha usajili kiko wazi?',
  prerequisite_waiver: 'Je, umepewa msamaha wa prerequisite?',
  prerequisites_met: 'Je, umekamilisha prerequisites zote za unit hii?',
  missed_exam: 'Je, ulikosa kufanya mtihani?',
  valid_reason: 'Je, ulikuwa na sababu inayokubalika?',
  documented_evidence: 'Je, una nyaraka za kuthibitisha sababu hiyo?',
  medical_grounds: 'Je, sababu hiyo ni ya kiafya?',
  days_since_exam: 'Mtihani ulifanyika siku ngapi zilizopita?',
  leave_reason_valid: 'Una sababu gani ya kuomba likizo ya masomo?',
  leave_duration_semesters: 'Unahitaji likizo ya mihula mingapi?',
  source_institution_recognised: 'Je, taasisi unayotoka inatambulika?',
  transcript_provided: 'Je, una transcript rasmi?',
  transfer_grade_pct: 'Ulipata alama ngapi kwenye unit unayotaka kuhamisha?',
  course_age_years: 'Ulikamilisha unit hiyo miaka mingapi iliyopita?',
  transfer_credit_pct: 'Unataka kuhamisha takriban asilimia ngapi ya credits?',
  courseCode: 'Unamaanisha unit gani? Tafadhali taja code, kwa mfano COM 316.',
};

const SW_VALUES = {
  exam_route: {
    special: 'mtihani maalum',
    supplementary: 'mtihani wa supplementary',
    retake: 'kurudia unit',
    no_route: 'hakuna njia iliyothibitishwa; wasiliana na Msajili',
  },
  progression_status: {
    proceed: 'kuendelea hatua inayofuata',
    proceed_with_carryover: 'kuendelea na units za carry-over',
    repeat_year_review: 'kupelekwa kwa mapitio kutokana na units zilizosalia',
    academic_probation: 'academic probation',
    discontinuation_review: 'kupelekwa kwa mapitio ya kusitishwa kwa masomo',
  },
};

const SW_OPERATORS = {
  '==': 'ni',
  '!=': 'si',
  '<': 'iko chini ya',
  '<=': 'haizidi',
  '>': 'inazidi',
  '>=': 'ni angalau',
  in: 'ni mojawapo ya',
  notin: 'si mojawapo ya',
};

const SW_DISCLAIMER =
  'Kumbuka: sheria na viwango hivi ni data ya mfano, si kanuni rasmi za chuo. Thibitisha na Academic Registry au handbook rasmi.';

function factLabel(fact) {
  return SW_FACTS[fact] || String(fact || '').replace(/_/g, ' ');
}

function valueLabel(fact, value) {
  if (typeof value === 'boolean') return value ? 'ndiyo' : 'hapana';
  return SW_VALUES[fact]?.[value] || String(value ?? 'haijulikani');
}

function entityValue(result, type) {
  return result.entities?.find((entity) => entity.type === type)?.value;
}

function missingQuestions(result) {
  return (result.missingInformation || []).map((item) =>
    SW_QUESTIONS[item.fact] || `Tafadhali toa taarifa kuhusu ${factLabel(item.fact)}.`,
  );
}

function localizeCondition(condition) {
  const expected = Array.isArray(condition.expected)
    ? condition.expected.map((value) => valueLabel(condition.fact, value)).join(', ')
    : valueLabel(condition.fact, condition.expected);
  const actual = condition.actual === undefined
    ? ''
    : ` (thamani iliyotolewa: ${valueLabel(condition.fact, condition.actual)})`;

  return `${factLabel(condition.fact)} ${SW_OPERATORS[condition.op] || condition.op} ${expected}${actual}`;
}

function localizeRule(rule) {
  const conditions = (rule.conditions || []).map(localizeCondition).join(' NA ');
  const conclusion = rule.conclusion || rule.then;
  if (!conclusion) return `Kanuni ${rule.id}.`;

  return `Kanuni ${rule.id}: IKIWA ${conditions || 'masharti husika yametimizwa'}; BASI ${factLabel(conclusion.fact)} ni ${valueLabel(conclusion.fact, conclusion.value)}.`;
}

function localizeAnswer(result) {
  const topic = SW_INTENTS[result.intent] || 'swali lako la masomo';

  if (result.intent === 'greeting') {
    return 'Habari! Naweza kusaidia kuhusu usajili wa units, prerequisites, mitihani, maendeleo ya masomo, likizo na uhamisho wa credits.';
  }
  if (result.intent === 'error') {
    return 'Samahani, mfumo umeshindwa kuchakata swali lako. Hakuna uamuzi wa kitaaluma uliofanywa.';
  }
  if (result.intent === 'unknown') {
    return 'Samahani, sijaelewa swali lako. Tafadhali eleza zaidi kuhusu jambo la masomo unaloulizia.';
  }
  if (result.intent === 'prerequisite_info') {
    const target = result.visualizationData?.targetCourse || entityValue(result, 'courseCode');
    if (!target) return SW_QUESTIONS.courseCode;

    const prerequisites = (result.prerequisites || []).map((item) => item.code);
    const list = prerequisites.length ? prerequisites.join(', ') : 'hakuna prerequisite zilizoorodheshwa';
    return `Kwa ${target}, prerequisites za moja kwa moja ni: ${list}. Taarifa hii inatokana na catalogue ya mfano.`;
  }
  if (result.intent === 'prerequisite_guidance') {
    return 'Prerequisite ni unit au sharti ambalo kwa kawaida hutakiwa kutimizwa kabla ya unit nyingine. Catalogue iliyopo ni ya mfano, si curriculum rasmi. Ukifeli prerequisite au mfumo ukikataa usajili, hifadhi ujumbe wa hitilafu na uwasiliane na idara au Academic Registry; ruhusa ya kusajili kwa wakati mmoja au waiver lazima ithibitishwe rasmi.';
  }
  if (result.intent === 'credit_transfer_guidance') {
    return 'Kwa uhamisho wa credits, wasiliana na Academic Registry au idara inayopokea credits na uombe utaratibu wa sasa. Unaweza kujiandaa na transcript rasmi, maelezo ya units/syllabi na taarifa za credits na mfumo wa alama, lakini thibitisha orodha rasmi ya nyaraka. Kiwango cha chini cha alama, idadi ya credits zinazoweza kuhamishwa, tarehe ya mwisho na masharti ya idhini hayajathibitishwa hapa; usichukulie kuwa credits zimekubaliwa kabla ya uamuzi wa maandishi.';
  }
  if (result.intent === 'supplementary_guidance') {
    return 'Maelezo ya jumla tu: mtihani wa supplementary ni nafasi tofauti ya tathmini inayotegemea kanuni za chuo; special exam na supplementary si lazima zitumie vigezo sawa. Karatina ilichapisha tangazo la usajili wa special/supplementary kwa mwaka wa masomo 2024/2025, lakini hilo halithibitishi masharti ya sasa. Alama ya kustahili, ada, tarehe, idadi ya majaribio na hatua baada ya kufeli lazima zithibitishwe kwenye tangazo na kanuni za sasa.';
  }
  if (result.intent === 'academic_leave_guidance') {
    return 'Karatina University inaorodhesha Leave of Absence Form kwenye ukurasa wake wa Featured Downloads. Kabla ya kusitisha masomo, pata utaratibu wa sasa kutoka Academic Registry, taja muda na sababu, wasilisha nyaraka wanazoomba, kisha subiri uthibitisho rasmi. Sababu zinazokubalika, nyaraka za lazima, muda wa juu, ada, tarehe na hatua za kurejea hazijathibitishwa hapa; wasiliana na Registry mapema kabla ya tarehe ya kurejea.';
  }

  if (result.missingInformation?.length) {
    return `Sina taarifa za kutosha kuamua kuhusu ${topic}. Tafadhali toa taarifa hizi: ${missingQuestions(result).join(' ')}`;
  }
  if (result.unknownPolicies?.length) {
    return `Siwezi kufanya uamuzi kuhusu ${topic} kwa sababu vigezo hivi havijafafanuliwa kwenye knowledge base: ${result.unknownPolicies.join(', ')}. Tafadhali thibitisha na Academic Registry.`;
  }
  if (result.decisionStatus === 'uncertain') {
    return `Siwezi kutoa uamuzi wa uhakika kuhusu ${topic} kutokana na taarifa zilizopo. Tafadhali wasiliana na Academic Registry.`;
  }
  if (result.outcome) {
    const outcome = valueLabel(result.outcome.fact, result.outcome.value);
    const decision = result.decisionStatus === 'eligible'
      ? 'Inaonekana unatimiza masharti'
      : result.decisionStatus === 'ineligible'
        ? 'Inaonekana hutimizi masharti'
        : 'Matokeo ya mfano';
    const provisional = result.outcome.provisional
      ? ' Matokeo haya ni ya muda na yanaweza kubadilika taarifa zaidi zikiletwa.'
      : '';
    return `${decision} kuhusu ${topic}: ${outcome}.${provisional} ${SW_DISCLAIMER}`;
  }
  if (result.decisionStatus === 'information') {
    return `Nimepata taarifa zinazohusiana na ${topic}. Maandishi ya sera yaliyorejeshwa yanapatikana kwa Kiingereza: ${result.answer}`;
  }

  return `Siwezi kutoa jibu la uhakika kuhusu ${topic}. ${SW_DISCLAIMER}`;
}

export class BilingualAdvisor {
  constructor(advisor) {
    if (!advisor || typeof advisor.answerStudentQuestion !== 'function') {
      throw new TypeError('BilingualAdvisor requires an AcademicAdvisor instance.');
    }
    this.advisor = advisor;
  }

  getLoadWarnings() { return this.advisor.getLoadWarnings(); }
  getKnowledgeStatus() { return this.advisor.getKnowledgeStatus(); }
  getCourses() { return this.advisor.getCourses(); }
  getCourse(code) { return this.advisor.getCourse(code); }
  getSupportedIntents() { return this.advisor.getSupportedIntents(); }

  answerStudentQuestion(question, studentProfile = {}, providedFacts = {}, options = {}) {
    const result = this.advisor.answerStudentQuestion(question, studentProfile, providedFacts, options);
    const language = result.nlp?.language;
    const useSwahili = language?.primary === 'sw'
      || (language?.codeSwitched && language.scores?.sw >= language.scores?.en);

    if (!useSwahili) return result;

    const answer = localizeAnswer(result);
    const ruleLines = (result.ruleChain || []).map(localizeRule);
    const references = (result.policyReferences || []).map((ref) => ref.id).filter(Boolean);
    const referenceText = references.length ? ` Marejeo ya vifungu: ${references.join(', ')}.` : '';
    const whyExplanation = ruleLines.length
      ? `KWA NINI: ${answer} ${ruleLines.join(' ')}${referenceText}`
      : `KWA NINI: ${answer}${referenceText}`;
    const howExplanation =
      `JINSI: Swali lilitambuliwa kama "${SW_INTENTS[result.intent] || result.intent}". ` +
      `Lugha iliyotambuliwa: Kiswahili. ` +
      `${ruleLines.length ? `Mfumo ulitathmini kanuni hizi: ${ruleLines.join(' ')}` : 'Hakuna mnyororo wa kanuni ulioripotiwa.'} ` +
      `Uhakika: ${result.confidence}; certainty factor: ${result.certaintyFactor}.`;
    const missing = missingQuestions(result);

    return {
      ...result,
      sourceAnswer: result.answer,
      sourceExplanation: result.explanation,
      sourceWhyExplanation: result.whyExplanation,
      sourceHowExplanation: result.howExplanation,
      sourceSuggestions: result.suggestions,
      responseLanguage: 'sw',
      answer,
      whyExplanation,
      howExplanation,
      explanation: [answer, whyExplanation, howExplanation, SW_DISCLAIMER].filter(Boolean).join('\n\n'),
      suggestions: missing.length
        ? missing
        : ['Thibitisha uamuzi wa mwisho na Academic Registry; kanuni zilizopakiwa ni za mfano.'],
    };
  }
}
