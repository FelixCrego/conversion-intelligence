module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const payload = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const normalized = normalizePayload(payload);
    if (!normalized.website || !normalized.primaryGoal || !normalized.audience) {
      return res.status(400).json({ error: 'website, primaryGoal, and audience are required.' });
    }

    const page = await scanPage(normalized.website);
    const result = buildResult(normalized, page);

    if (normalized.competitors.length) {
      const items = [];
      for (const website of normalized.competitors) {
        try {
          const competitorPage = await scanPage(website);
          items.push(buildCompetitor(website, competitorPage));
        } catch (error) {
          items.push({
            label: safeHost(website),
            website,
            ctaCount: 0,
            proofSignals: 0,
            forms: 0,
            readout: `The competitor page could not be scanned cleanly: ${error.message.slice(0, 120)}`
          });
        }
      }
      result.competitorComparison = {
        items,
        summary: summarizeCompetitors(items)
      };
    }

    if (!process.env.OPENAI_API_KEY) {
      return res.status(200).json({
        mode: 'heuristic',
        ...result
      });
    }

    try {
      const aiAnalysis = await generateAiRead(normalized, page, result);
      return res.status(200).json({
        mode: 'ai',
        ...result,
        aiAnalysis
      });
    } catch (error) {
      return res.status(200).json({
        mode: 'heuristic',
        ...result,
        aiAnalysis: {
          blocks: [
            result.summary,
            'The AI layer was unavailable, so the engine fell back to the structural conversion read.',
            error.message.slice(0, 180)
          ]
        }
      });
    }
  } catch (error) {
    return res.status(200).json({
      mode: 'heuristic',
      scores: { messaging: 0, cta: 0, trust: 0, friction: 0 },
      headline: 'The engine could not complete the scan.',
      summary: 'The request failed before the page diagnosis could be analyzed.',
      pageSnapshot: {
        statusLabel: 'Failed',
        url: '',
        headline: '',
        ctaCount: 0,
        forms: 0,
        proofSignals: 0,
        note: error.message.slice(0, 180)
      },
      priorities: [],
      callouts: [],
      ctaInventory: [],
      trustInventory: [],
      frictionMap: [],
      actions: [],
      competitorComparison: { items: [], summary: '' },
      aiAnalysis: { blocks: ['The scan failed before a strategy readout could be generated.'] }
    });
  }
};

function normalizePayload(payload) {
  return {
    website: normalizeUrl(payload.website),
    primaryGoal: cleanString(payload.primaryGoal),
    audience: cleanString(payload.audience),
    pageType: cleanString(payload.pageType),
    trafficSource: cleanString(payload.trafficSource),
    competitors: normalizeList(payload.competitors).map(normalizeUrl).slice(0, 2),
    notes: cleanString(payload.notes)
  };
}

function normalizeUrl(input) {
  const value = cleanString(input);
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value}`;
}

function normalizeList(value) {
  if (Array.isArray(value)) return value.map(cleanString).filter(Boolean);
  return cleanString(value)
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function cleanString(value) {
  return String(value || '').trim();
}

async function scanPage(url) {
  let parsed;
  try {
    parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) throw new Error('Invalid protocol');
  } catch {
    throw new Error('Invalid URL');
  }

  const response = await fetch(parsed.toString(), {
    redirect: 'follow',
    headers: { 'User-Agent': 'ConversionIntelligence/1.0 (+https://conversion-intelligence-one.vercel.app)' }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    throw new Error('Non-HTML content');
  }

  const html = await response.text();
  return extractPageSignals(response.url || parsed.toString(), html);
}

function extractPageSignals(url, html) {
  const cleanHtml = html || '';
  const text = stripTags(cleanHtml).replace(/\s+/g, ' ').trim();
  const title = cleanText(matchOne(cleanHtml, /<title[^>]*>([\s\S]*?)<\/title>/i));
  const metaDescription = cleanText(matchMeta(cleanHtml, 'description'));
  const h1s = matchAll(cleanHtml, /<h1[^>]*>([\s\S]*?)<\/h1>/gi).map(cleanText).filter(Boolean).slice(0, 3);
  const h2s = matchAll(cleanHtml, /<h2[^>]*>([\s\S]*?)<\/h2>/gi).map(cleanText).filter(Boolean).slice(0, 8);
  const ctaTexts = extractCtaTexts(cleanHtml);
  const forms = (cleanHtml.match(/<form\b/gi) || []).length;
  const inputs = (cleanHtml.match(/<input\b|<select\b|<textarea\b/gi) || []).length;
  const phoneVisible = /\b(?:\+?1[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/.test(text);
  const emailVisible = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text);
  const proofSignals = countKeywordHits(text, ['testimonial', 'review', 'results', 'case study', 'success story', 'trusted', 'years of experience', 'clients']);
  const urgencySignals = countKeywordHits(text, ['call now', 'book now', 'get started', 'limited', 'today', 'fast', 'immediately']);
  const reassuranceSignals = countKeywordHits(text, ['no obligation', 'free', 'no pressure', 'confidential', 'trusted', 'guarantee']);
  const headline = h1s[0] || title || '';
  const wordCount = text ? text.split(/\s+/).length : 0;
  const heroText = [headline, h2s[0], metaDescription].filter(Boolean).join(' | ');

  return {
    url,
    title,
    metaDescription,
    h1s,
    h2s,
    headline,
    heroText,
    ctaTexts,
    forms,
    inputs,
    phoneVisible,
    emailVisible,
    proofSignals,
    urgencySignals,
    reassuranceSignals,
    wordCount,
    hasSchemaSignal: /application\/ld\+json/i.test(cleanHtml),
    rawText: text
  };
}

function buildResult(input, page) {
  const scores = {
    messaging: scoreMessaging(page, input),
    cta: scoreCta(page, input),
    trust: scoreTrust(page),
    friction: scoreFriction(page)
  };

  const weakest = Object.entries(scores).sort((a, b) => a[1] - b[1])[0][0];
  return {
    scores,
    headline: headlineForWeakest(weakest),
    summary: summaryForPage(scores, page, input),
    pageSnapshot: {
      statusLabel: 'Complete',
      url: page.url,
      headline: page.headline,
      ctaCount: page.ctaTexts.length,
      forms: page.forms,
      proofSignals: page.proofSignals,
      note: buildSnapshotNote(page)
    },
    priorities: buildPriorities(scores, page, input),
    callouts: buildCallouts(page),
    ctaInventory: buildCtaInventory(page),
    trustInventory: buildTrustInventory(page),
    frictionMap: buildFrictionMap(page),
    actions: buildActions(scores, page, input),
    competitorComparison: { items: [], summary: '' },
    aiAnalysis: { blocks: buildFallbackBlocks(scores, page, input) }
  };
}

function buildCompetitor(website, page) {
  return {
    label: safeHost(website),
    website,
    ctaCount: page.ctaTexts.length,
    proofSignals: page.proofSignals,
    forms: page.forms,
    readout: `The engine found ${page.ctaTexts.length} notable CTA${page.ctaTexts.length === 1 ? '' : 's'}, ${page.proofSignals} proof signal${page.proofSignals === 1 ? '' : 's'}, and ${page.forms} form${page.forms === 1 ? '' : 's'} on the scanned competitor page.`
  };
}

function scoreMessaging(page, input) {
  let score = 0;
  score += page.headline ? 24 : 0;
  score += page.metaDescription ? 10 : 0;
  score += page.h2s.length ? 8 : 0;
  score += containsAny(page.headline, [input.primaryGoal, input.audience]) ? 18 : 4;
  score += between(page.wordCount, 250, 2200) ? 14 : page.wordCount > 100 ? 7 : 0;
  score += page.heroText.length > 40 ? 10 : 0;
  return clamp(score);
}

function scoreCta(page) {
  let score = 0;
  score += page.ctaTexts.length >= 3 ? 30 : page.ctaTexts.length >= 1 ? 16 : 0;
  score += page.urgencySignals > 0 ? 10 : 0;
  score += page.forms > 0 ? 10 : 0;
  score += page.ctaTexts.some((text) => /call|book|schedule|get started|offer|quote|apply/i.test(text)) ? 18 : 0;
  score += page.phoneVisible ? 8 : 0;
  return clamp(score);
}

function scoreTrust(page) {
  let score = 0;
  score += page.proofSignals * 10;
  score += page.phoneVisible ? 10 : 0;
  score += page.emailVisible ? 6 : 0;
  score += page.reassuranceSignals * 6;
  score += page.hasSchemaSignal ? 8 : 0;
  return clamp(score);
}

function scoreFriction(page) {
  let score = 100;
  if (page.forms > 1) score -= 10;
  if (page.inputs > 8) score -= 25;
  else if (page.inputs > 5) score -= 15;
  else if (page.inputs > 0) score -= 6;
  if (page.ctaTexts.length === 0) score -= 28;
  if (!page.phoneVisible && !page.emailVisible && page.forms === 0) score -= 20;
  if (page.wordCount > 2600) score -= 12;
  if (!page.headline) score -= 18;
  return clamp(score);
}

function buildSnapshotNote(page) {
  const parts = [];
  if (!page.headline) parts.push('No strong headline was detected.');
  if (page.ctaTexts.length < 2) parts.push('CTA coverage looks light.');
  if (page.proofSignals === 0) parts.push('Proof language looks thin.');
  if (page.inputs > 6) parts.push('The form likely asks for a lot up front.');
  if (!parts.length) parts.push('The page has the basic conversion structure in place, but still needs prioritization around messaging, CTA pressure, and trust timing.');
  return parts.join(' ');
}

function buildPriorities(scores, page, input) {
  const list = [];
  const weakest = Object.entries(scores).sort((a, b) => a[1] - b[1]).map(([key]) => key);

  weakest.forEach((key, index) => {
    const level = scores[key] < 45 ? 'critical' : scores[key] < 65 ? 'high' : 'medium';
    const template = {
      messaging: {
        title: 'Clarify the page promise faster',
        detail: `The page likely takes too long to say what it does, who it is for, and why ${input.audience} should act. Tighten the headline and the first visible support copy.`
      },
      cta: {
        title: 'Increase CTA pressure without making the page feel pushy',
        detail: 'The page likely does not create enough momentum toward the ask. The next fix is clearer CTA language, better repetition, and a stronger path to action.'
      },
      trust: {
        title: 'Raise confidence before the ask',
        detail: 'The page needs more proof, reassurance, and visible trust signals earlier so the visitor feels safe acting.'
      },
      friction: {
        title: 'Reduce preventable friction in the path to conversion',
        detail: 'The structure likely makes visitors hesitate before acting. Simplify the path, reduce form pressure, and make contact options easier to trust.'
      }
    };
    list.push({ ...template[key], level, rank: index + 1 });
  });

  return list.slice(0, 4);
}

function buildCallouts(page) {
  const items = [];

  if (!page.headline) {
    items.push({
      title: 'The page does not show a clear primary headline',
      detail: 'Without a strong H1 or page-level headline, visitors have to work too hard to understand the page promise immediately.',
      page: trimText(page.url, 72),
      severity: 'critical'
    });
  } else if (!containsActionLanguage(page.headline)) {
    items.push({
      title: 'The headline may be too soft or too generic',
      detail: 'The current headline does not strongly communicate an action, outcome, or specific value proposition. That usually weakens conversion fast.',
      page: trimText(page.headline, 72),
      severity: 'high'
    });
  }

  if (page.ctaTexts.length === 0) {
    items.push({
      title: 'There is no strong visible CTA language',
      detail: 'The engine did not find a clear action prompt like call, book, get started, request, or offer. Visitors may not know what to do next.',
      page: trimText(page.url, 72),
      severity: 'critical'
    });
  } else if (page.ctaTexts.length === 1) {
    items.push({
      title: 'CTA coverage looks too thin',
      detail: 'The page only surfaced one notable CTA. Stronger pages usually repeat the action path with clearer timing and placement.',
      page: trimText(page.ctaTexts[0], 72),
      severity: 'high'
    });
  }

  if (page.proofSignals === 0) {
    items.push({
      title: 'Proof looks too light before the ask',
      detail: 'The engine did not detect obvious review, testimonial, result, or case-study language. That weakens confidence before form or call action.',
      page: trimText(page.url, 72),
      severity: 'high'
    });
  }

  if (page.inputs > 8) {
    items.push({
      title: 'The form likely asks too much too early',
      detail: `The page shows about ${page.inputs} form fields. That is often enough to suppress action unless trust and urgency are very strong.`,
      page: trimText(page.url, 72),
      severity: 'medium'
    });
  }

  if (!items.length) {
    items.push({
      title: 'The page has the base conversion structure, but sequencing still matters',
      detail: 'The biggest gains now likely come from sharper messaging, stronger proof timing, and a better CTA rhythm rather than one obvious missing element.',
      page: trimText(page.url, 72),
      severity: 'medium'
    });
  }

  return items.slice(0, 6);
}

function buildCtaInventory(page) {
  if (!page.ctaTexts.length) return [];
  return page.ctaTexts.slice(0, 8).map((cta, index) => ({
    title: cta,
    detail: index === 0
      ? 'This is one of the strongest visible CTA phrases the engine found on the page.'
      : 'This CTA contributes to the page’s action pressure and conversion path.',
    type: 'CTA',
    strength: index < 2 ? 'strong signal' : 'supporting signal'
  }));
}

function buildTrustInventory(page) {
  const items = [];
  if (page.phoneVisible) {
    items.push({ title: 'Visible phone number', detail: 'A visible phone number can reduce hesitation, especially for higher-trust or urgent buying decisions.', type: 'trust', strength: 'strong signal' });
  }
  if (page.emailVisible) {
    items.push({ title: 'Visible email address', detail: 'An accessible email address gives the page a clearer contact footprint.', type: 'trust', strength: 'supporting signal' });
  }
  if (page.proofSignals > 0) {
    items.push({ title: 'Proof / review language detected', detail: `The engine found about ${page.proofSignals} proof-related language signal${page.proofSignals === 1 ? '' : 's'} on the page.`, type: 'trust', strength: page.proofSignals > 2 ? 'strong signal' : 'supporting signal' });
  }
  if (page.reassuranceSignals > 0) {
    items.push({ title: 'Reassurance language detected', detail: 'The page includes wording that lowers risk or reduces hesitation, such as no obligation or no pressure framing.', type: 'trust', strength: 'supporting signal' });
  }
  if (page.hasSchemaSignal) {
    items.push({ title: 'Structured data present', detail: 'Structured data was detected, which can reinforce clarity and entity signals.', type: 'trust', strength: 'supporting signal' });
  }
  return items;
}

function buildFrictionMap(page) {
  const items = [];
  if (page.inputs > 8) {
    items.push({ title: 'Form pressure is likely high', detail: `The page shows about ${page.inputs} fields across its forms, which can be enough to suppress action if the trust layer is not strong enough.`, level: 'critical' });
  } else if (page.inputs > 5) {
    items.push({ title: 'Form length may be introducing hesitation', detail: `The page shows about ${page.inputs} fields. That is not necessarily fatal, but it can reduce completions depending on traffic quality and trust.`, level: 'high' });
  }
  if (page.ctaTexts.length === 0) {
    items.push({ title: 'Visitors may not know what to do next', detail: 'The engine did not find a strong action path. That creates hesitation even if the offer is decent.', level: 'critical' });
  }
  if (!page.phoneVisible && !page.emailVisible && page.forms === 0) {
    items.push({ title: 'The contact path looks too hidden', detail: 'There is no obvious visible phone, email, or form path. That creates unnecessary friction for ready buyers.', level: 'high' });
  }
  if (page.wordCount > 2600) {
    items.push({ title: 'The page may be forcing too much reading before action', detail: 'Longer pages are not inherently bad, but without stronger CTA timing and proof structure they can reduce momentum.', level: 'medium' });
  }
  if (!items.length) {
    items.push({ title: 'No dominant structural friction point was isolated', detail: 'The next gains likely come from message sharpness and proof timing more than one clear form or navigation issue.', level: 'medium' });
  }
  return items;
}

function buildActions(scores, page, input) {
  const items = [];

  if (scores.messaging < 70) {
    items.push({
      title: 'Rewrite the hero section around the actual conversion goal',
      detail: `Make the first visible message clearer around "${input.primaryGoal}" for ${input.audience}, and remove generic phrasing that delays understanding.`
    });
  }

  if (scores.cta < 70) {
    items.push({
      title: 'Increase CTA visibility and repetition',
      detail: 'Use clearer CTA language, repeat it earlier and again after trust-building sections, and reduce ambiguity around the next step.'
    });
  }

  if (scores.trust < 70) {
    items.push({
      title: 'Move proof and reassurance closer to the decision point',
      detail: 'Add or reposition reviews, results, case studies, contact visibility, and low-risk language before the primary ask.'
    });
  }

  if (scores.friction < 70) {
    items.push({
      title: 'Reduce form pressure or add a lighter first-step conversion option',
      detail: 'If the page asks for too much too early, shorten the form or add a simpler first CTA like call, text, or quick inquiry.'
    });
  }

  if (!items.length) {
    items.push({
      title: 'The page has a stable base, so refine sequencing and proof timing',
      detail: 'At this point the next gains likely come from sharper message hierarchy, stronger trust timing, and better CTA rhythm.'
    });
  }

  return items.slice(0, 5);
}

function buildFallbackBlocks(scores, page, input) {
  const weakest = Object.entries(scores).sort((a, b) => a[1] - b[1])[0][0];
  return [
    `The biggest conversion pressure point appears to be ${weakest}. That means the page is likely losing qualified visitors before the primary action happens.`,
    page.ctaTexts.length < 2
      ? 'The CTA path looks too light. The page likely needs stronger action language and more deliberate CTA repetition.'
      : 'The page has a visible action path, but its sequencing and clarity still need tightening to convert better.',
    page.proofSignals === 0
      ? 'Trust is probably breaking too early because the page does not show enough visible proof before asking for commitment.'
      : 'The page has some trust layer present, but the next gains likely come from moving that proof closer to the highest-friction decision point.',
    `For this page, the conversion goal is "${input.primaryGoal}" and the audience is ${input.audience}. The best next fix is the one that makes that goal feel clearer, safer, and easier to act on.`
  ];
}

async function generateAiRead(input, page, result) {
  const prompt = `
You are Conversion Intelligence, an operator-grade conversion strategist.
You are given:
1. intake inputs
2. a scan of the submitted page
3. heuristic scores
4. the engine's leak findings and action list

Return strict JSON with:
- blocks: array of 4 concise, sharp paragraphs

Your job:
- explain what is most likely suppressing conversion
- explain what fix should happen first
- connect the page scan to the stated conversion goal and audience
- avoid fluff and generic CRO language

Inputs:
${JSON.stringify(input, null, 2)}

Page scan:
${JSON.stringify({
  url: page.url,
  title: page.title,
  metaDescription: page.metaDescription,
  headline: page.headline,
  h2s: page.h2s,
  ctaTexts: page.ctaTexts,
  forms: page.forms,
  inputs: page.inputs,
  phoneVisible: page.phoneVisible,
  emailVisible: page.emailVisible,
  proofSignals: page.proofSignals,
  reassuranceSignals: page.reassuranceSignals,
  wordCount: page.wordCount
}, null, 2)}

Engine result:
${JSON.stringify({
  scores: result.scores,
  headline: result.headline,
  summary: result.summary,
  priorities: result.priorities,
  callouts: result.callouts,
  frictionMap: result.frictionMap,
  actions: result.actions,
  competitorComparison: result.competitorComparison
}, null, 2)}

Be direct, practical, and commercially useful.`;

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: 'gpt-5.4-mini',
      input: prompt,
      text: { format: { type: 'json_object' } }
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || 'OpenAI request failed');
  }

  const data = await response.json();
  const rawText =
    data.output_text ||
    data.output?.map((item) => item?.content?.map((c) => c?.text || '').join('')).join('') ||
    '{}';

  try {
    const parsed = JSON.parse(rawText);
    return {
      blocks: Array.isArray(parsed.blocks) ? parsed.blocks.filter(Boolean).slice(0, 4) : result.aiAnalysis.blocks
    };
  } catch {
    return { blocks: result.aiAnalysis.blocks };
  }
}

function summarizeCompetitors(items) {
  const viable = items.filter((item) => item.ctaCount || item.proofSignals || item.forms);
  if (!viable.length) return 'The competitor crawl did not return enough usable data to build a meaningful contrast.';
  const strongestProof = viable.reduce((best, item) => item.proofSignals > best.proofSignals ? item : best, viable[0]);
  const strongestCta = viable.reduce((best, item) => item.ctaCount > best.ctaCount ? item : best, viable[0]);
  return `The strongest competitor proof footprint came from ${strongestProof.label}, while the heaviest CTA coverage came from ${strongestCta.label}. That contrast helps show whether your gap is trust timing or action pressure first.`;
}

function headlineForWeakest(weakest) {
  const map = {
    messaging: 'The page likely loses people before the promise is fully clear.',
    cta: 'The page likely is not creating enough momentum toward action.',
    trust: 'Confidence likely breaks before the page asks for commitment.',
    friction: 'The structure is likely making conversion feel harder than it should.'
  };
  return map[weakest] || 'The page has a real conversion bottleneck worth fixing.';
}

function summaryForPage(scores, page, input) {
  return `The engine scanned ${trimText(page.url, 60)} for a ${input.primaryGoal} outcome and found the most pressure around ${Object.entries(scores).sort((a, b) => a[1] - b[1]).slice(0, 2).map(([key]) => key).join(' and ')}. The page has ${page.ctaTexts.length} notable CTA signal${page.ctaTexts.length === 1 ? '' : 's'}, ${page.proofSignals} proof signal${page.proofSignals === 1 ? '' : 's'}, and about ${page.inputs} form field${page.inputs === 1 ? '' : 's'} visible to the engine.`;
}

function containsAny(text, values) {
  const lower = String(text || '').toLowerCase();
  return values.some((value) => lower.includes(String(value || '').toLowerCase()));
}

function containsActionLanguage(text) {
  return /get|book|sell|buy|start|schedule|request|call|offer|quote|grow|improve|build/i.test(String(text || ''));
}

function countKeywordHits(text, keywords) {
  const lower = String(text || '').toLowerCase();
  return keywords.reduce((count, keyword) => count + (lower.includes(keyword.toLowerCase()) ? 1 : 0), 0);
}

function between(value, min, max) {
  return value >= min && value <= max;
}

function clamp(value) {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

function extractCtaTexts(html) {
  const rawMatches = [];
  const regex = /<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match;

  while ((match = regex.exec(String(html || ''))) !== null) {
    const attrs = match[2] || '';
    const text = cleanText(match[3]);

    if (!text || text.length > 90) continue;
    if (/^(menu|close|open|next|previous|back|home)$/i.test(text)) continue;

    const attrSignal = /cta|button|btn|submit|apply|quote|offer|book|schedule|contact|demo|get-started/i.test(attrs);
    const textSignal = /call|book|start|get|offer|quote|contact|apply|schedule|learn more|demo|submit|request|check|get my|see my|scan|audit/i.test(text);
    if (!attrSignal && !textSignal) continue;

    rawMatches.push(text.replace(/\s+/g, ' ').trim());
  }

  return [...new Set(rawMatches)].slice(0, 16);
}

function cleanText(text) {
  return stripTags(text).replace(/\s+/g, ' ').trim();
}

function matchOne(html, regex) {
  const match = String(html || '').match(regex);
  return match?.[1] || '';
}

function matchAll(html, regex) {
  const values = [];
  let match;
  while ((match = regex.exec(String(html || ''))) !== null) {
    values.push(match[1] || '');
  }
  return values;
}

function matchMeta(html, name) {
  const regexA = new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([\\s\\S]*?)["'][^>]*>`, 'i');
  const regexB = new RegExp(`<meta[^>]+content=["']([\\s\\S]*?)["'][^>]+name=["']${name}["'][^>]*>`, 'i');
  return matchOne(html, regexA) || matchOne(html, regexB);
}

function trimText(value, max) {
  const text = cleanString(value);
  return text.length > max ? `${text.slice(0, max - 3)}...` : text;
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return cleanString(url);
  }
}
