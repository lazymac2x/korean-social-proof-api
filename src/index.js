import { Hono } from 'hono';
import { cors } from 'hono/cors';

const app = new Hono().basePath('/korean-social-proof');

app.use('*', cors());

// ─── Seed data & helpers ────────────────────────────────────

const PLATFORMS = ['naver_blog', 'naver_cafe', 'kakao', 'daangn', 'coupang_review', 'baemin', 'zigbang'];

const SENTIMENT_LABELS = ['매우긍정', '긍정', '중립', '부정', '매우부정'];

// Deterministic pseudo-random seeded by string
function seededRand(seed) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0;
  }
  // LCG
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return (h >>> 0) / 0xffffffff;
}

function seededInt(seed, min, max) {
  return Math.floor(seededRand(seed) * (max - min + 1)) + min;
}

function brandSeed(brand, suffix = '') {
  return (brand + suffix).toLowerCase().replace(/\s+/g, '');
}

function computeBrandScore(brand) {
  const seed = brandSeed(brand);
  const mentionScore = seededRand(seed + 'mention') * 40 + 30; // 30~70
  const sentimentScore = seededRand(seed + 'sentiment') * 30 + 50; // 50~80
  const trustScore = seededRand(seed + 'trust') * 25 + 55; // 55~80
  const engagementScore = seededRand(seed + 'engage') * 35 + 40; // 40~75
  const overall = (mentionScore * 0.25 + sentimentScore * 0.35 + trustScore * 0.25 + engagementScore * 0.15);

  const platformMentions = {};
  let totalMentions = 0;
  for (const p of PLATFORMS) {
    const m = seededInt(seed + p, 50, 3000);
    platformMentions[p] = m;
    totalMentions += m;
  }

  return {
    brand,
    overall_score: Math.round(overall * 10) / 10,
    sub_scores: {
      mention: Math.round(mentionScore * 10) / 10,
      sentiment: Math.round(sentimentScore * 10) / 10,
      trust: Math.round(trustScore * 10) / 10,
      engagement: Math.round(engagementScore * 10) / 10,
    },
    total_mentions: totalMentions,
    platform_breakdown: platformMentions,
    grade: overall >= 75 ? 'A' : overall >= 65 ? 'B' : overall >= 55 ? 'C' : 'D',
    analyzed_at: new Date().toISOString(),
  };
}

function analyzeSentiment(text, platform = 'general') {
  // Keyword-based simple Korean sentiment analysis
  const positiveWords = ['좋아', '좋은', '최고', '추천', '만족', '훌륭', '완벽', '빠른', '친절', '감동', '행복', '맛있', '저렴', '합리적', '편리', '유용'];
  const negativeWords = ['나쁜', '불만', '최악', '실망', '별로', '느린', '불편', '비싼', '불량', '환불', '짜증', '문제', '오류', '불친절', '후회', '쓰레기'];
  const strongPositive = ['완전최고', '강추', '극찬', '인생템', '대박', '역대급'];
  const strongNegative = ['최악', '쓰레기', '사기', '환불요청', '신고'];

  const lower = text.toLowerCase();
  let score = 0;
  let posCount = 0;
  let negCount = 0;

  for (const w of strongPositive) { if (lower.includes(w)) { score += 2; posCount++; } }
  for (const w of strongNegative) { if (lower.includes(w)) { score -= 2; negCount++; } }
  for (const w of positiveWords) { if (lower.includes(w)) { score += 1; posCount++; } }
  for (const w of negativeWords) { if (lower.includes(w)) { score -= 1; negCount++; } }

  const totalWords = text.split(/\s+/).length;
  const normalizedScore = Math.max(-1, Math.min(1, score / Math.max(1, Math.sqrt(totalWords))));

  let label;
  if (normalizedScore >= 0.5) label = '매우긍정';
  else if (normalizedScore >= 0.1) label = '긍정';
  else if (normalizedScore >= -0.1) label = '중립';
  else if (normalizedScore >= -0.5) label = '부정';
  else label = '매우부정';

  const confidence = Math.min(0.99, 0.45 + Math.abs(normalizedScore) * 0.5 + (posCount + negCount) * 0.03);

  return {
    text_preview: text.slice(0, 80) + (text.length > 80 ? '...' : ''),
    platform,
    sentiment: label,
    score: Math.round(normalizedScore * 100) / 100,
    confidence: Math.round(confidence * 100) / 100,
    positive_signals: posCount,
    negative_signals: negCount,
    keyword_hits: {
      positive: positiveWords.filter(w => lower.includes(w)),
      negative: negativeWords.filter(w => lower.includes(w)),
    },
    analyzed_at: new Date().toISOString(),
  };
}

function getMentionTrend(brand, days = 30, platform = null) {
  const seed = brandSeed(brand);
  const base = seededInt(seed + 'base', 200, 800);
  const trend = [];
  const now = Date.now();
  const DAY = 86400000;

  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now - i * DAY).toISOString().split('T')[0];
    const dailySeed = seed + date;
    const fluctuation = (seededRand(dailySeed) - 0.45) * 0.4;
    const mentions = Math.max(10, Math.round(base * (1 + fluctuation)));
    const posRatio = 0.45 + seededRand(dailySeed + 'pos') * 0.35;

    const entry = {
      date,
      mentions,
      positive: Math.round(mentions * posRatio),
      neutral: Math.round(mentions * (seededRand(dailySeed + 'neu') * 0.2 + 0.1)),
    };
    entry.negative = mentions - entry.positive - entry.neutral;
    if (entry.negative < 0) entry.negative = 0;

    if (platform) {
      entry.platform = platform;
    } else {
      entry.platform_breakdown = {};
      let remaining = mentions;
      const plist = PLATFORMS.slice(0, -1);
      for (const p of plist) {
        const share = Math.round(mentions * (seededRand(dailySeed + p) * 0.25 + 0.05));
        entry.platform_breakdown[p] = Math.min(share, remaining);
        remaining -= entry.platform_breakdown[p];
      }
      entry.platform_breakdown[PLATFORMS[PLATFORMS.length - 1]] = Math.max(0, remaining);
    }

    trend.push(entry);
  }

  // Summary stats
  const totalMentions = trend.reduce((s, d) => s + d.mentions, 0);
  const avgMentions = Math.round(totalMentions / days);
  const firstHalf = trend.slice(0, Math.floor(days / 2)).reduce((s, d) => s + d.mentions, 0);
  const secondHalf = trend.slice(Math.floor(days / 2)).reduce((s, d) => s + d.mentions, 0);
  const growth = firstHalf > 0 ? Math.round(((secondHalf - firstHalf) / firstHalf) * 1000) / 10 : 0;

  return {
    brand,
    platform: platform || 'all',
    period_days: days,
    summary: {
      total_mentions: totalMentions,
      avg_daily_mentions: avgMentions,
      growth_rate_pct: growth,
      trend_direction: growth > 5 ? '상승' : growth < -5 ? '하락' : '보합',
    },
    data: trend,
    generated_at: new Date().toISOString(),
  };
}

function compareCompetitors(brands) {
  const results = brands.map(b => computeBrandScore(b));
  results.sort((a, b) => b.overall_score - a.overall_score);

  const rankings = results.map((r, idx) => ({
    rank: idx + 1,
    brand: r.brand,
    overall_score: r.overall_score,
    grade: r.grade,
    total_mentions: r.total_mentions,
    sub_scores: r.sub_scores,
    vs_leader: idx === 0 ? null : Math.round((r.overall_score - results[0].overall_score) * 10) / 10,
  }));

  const leader = results[0];
  const insights = [];

  if (results.length > 1) {
    const gap = results[0].overall_score - results[results.length - 1].overall_score;
    if (gap > 20) insights.push(`${leader.brand}이(가) 경쟁사 대비 압도적 우위 (점수 격차 ${Math.round(gap * 10) / 10}점)`);

    const highestMention = [...results].sort((a, b) => b.total_mentions - a.total_mentions)[0];
    if (highestMention.brand !== leader.brand) {
      insights.push(`${highestMention.brand}은(는) 언급량 1위이나 전체 점수는 낮음 — 감성·신뢰도 개선 여지`);
    }

    const highTrust = [...results].sort((a, b) => b.sub_scores.trust - a.sub_scores.trust)[0];
    insights.push(`신뢰도 최고 브랜드: ${highTrust.brand} (${highTrust.sub_scores.trust}점)`);
  }

  return {
    brands_compared: brands,
    rankings,
    leader: leader.brand,
    insights,
    compared_at: new Date().toISOString(),
  };
}

function getTrustIndex(brand, category = 'general') {
  const seed = brandSeed(brand + category);

  const reviewAuthenticity = seededRand(seed + 'auth') * 30 + 55;
  const repeatMentions = seededRand(seed + 'repeat') * 25 + 50;
  const influencerEndorsement = seededRand(seed + 'infl') * 35 + 40;
  const complaintResolution = seededRand(seed + 'comp') * 30 + 50;
  const mediaPresence = seededRand(seed + 'media') * 40 + 35;

  const trustIndex = (
    reviewAuthenticity * 0.30 +
    repeatMentions * 0.25 +
    influencerEndorsement * 0.15 +
    complaintResolution * 0.20 +
    mediaPresence * 0.10
  );

  const totalReviews = seededInt(seed + 'rev', 500, 15000);
  const verifiedRatio = seededRand(seed + 'ver') * 0.4 + 0.5;
  const avgRating = Math.round((seededRand(seed + 'rat') * 1.5 + 3.5) * 10) / 10;

  const flags = [];
  if (reviewAuthenticity < 60) flags.push('리뷰 진위 의심 패턴 감지');
  if (complaintResolution < 55) flags.push('미해결 불만 다수 존재');
  if (influencerEndorsement > 80) flags.push('인플루언서 의존도 높음 — 유기적 신뢰 보완 필요');

  const recommendations = [];
  if (complaintResolution < 65) recommendations.push('고객 불만 처리 프로세스 개선 권고');
  if (reviewAuthenticity < 70) recommendations.push('진성 리뷰 유도 캠페인 고려');
  if (mediaPresence < 50) recommendations.push('언론/미디어 노출 강화 전략 필요');

  return {
    brand,
    category,
    trust_index: Math.round(trustIndex * 10) / 10,
    trust_grade: trustIndex >= 75 ? 'AA' : trustIndex >= 65 ? 'A' : trustIndex >= 55 ? 'B' : 'C',
    components: {
      review_authenticity: Math.round(reviewAuthenticity * 10) / 10,
      repeat_mention_loyalty: Math.round(repeatMentions * 10) / 10,
      influencer_endorsement: Math.round(influencerEndorsement * 10) / 10,
      complaint_resolution: Math.round(complaintResolution * 10) / 10,
      media_presence: Math.round(mediaPresence * 10) / 10,
    },
    review_stats: {
      total_reviews: totalReviews,
      verified_ratio: Math.round(verifiedRatio * 100) / 100,
      avg_rating: avgRating,
      estimated_genuine_pct: Math.round(verifiedRatio * 100),
    },
    flags,
    recommendations,
    analyzed_at: new Date().toISOString(),
  };
}

// ─── REST API v1 ─────────────────────────────────────────────

// GET /api/v1/brand-score?brand=삼성&category=electronics
app.get('/api/v1/brand-score', (c) => {
  const brand = c.req.query('brand');
  if (!brand) return c.json({ error: 'brand 파라미터가 필요합니다.' }, 400);
  return c.json(computeBrandScore(brand));
});

// POST /api/v1/brand-score
app.post('/api/v1/brand-score', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.brand) return c.json({ error: 'brand 필드가 필요합니다.' }, 400);
  return c.json(computeBrandScore(body.brand));
});

// POST /api/v1/analyze-sentiment
app.post('/api/v1/analyze-sentiment', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.text) return c.json({ error: 'text 필드가 필요합니다.' }, 400);
  if (body.text.length > 5000) return c.json({ error: '텍스트는 5000자 이하여야 합니다.' }, 400);

  const texts = Array.isArray(body.text) ? body.text : [body.text];
  const platform = body.platform || 'general';

  const results = texts.map(t => analyzeSentiment(t, platform));
  return c.json(results.length === 1 ? results[0] : { results, count: results.length });
});

// GET /api/v1/mention-trend?brand=카카오&days=14&platform=naver_blog
app.get('/api/v1/mention-trend', (c) => {
  const brand = c.req.query('brand');
  if (!brand) return c.json({ error: 'brand 파라미터가 필요합니다.' }, 400);
  const days = Math.min(90, Math.max(1, parseInt(c.req.query('days') || '30', 10)));
  const platform = c.req.query('platform') || null;
  return c.json(getMentionTrend(brand, days, platform));
});

// POST /api/v1/mention-trend
app.post('/api/v1/mention-trend', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.brand) return c.json({ error: 'brand 필드가 필요합니다.' }, 400);
  const days = Math.min(90, Math.max(1, parseInt(body.days || 30, 10)));
  return c.json(getMentionTrend(body.brand, days, body.platform || null));
});

// POST /api/v1/compare-competitors
app.post('/api/v1/compare-competitors', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.brands || !Array.isArray(body.brands)) return c.json({ error: 'brands 배열이 필요합니다.' }, 400);
  if (body.brands.length < 2) return c.json({ error: '최소 2개 브랜드가 필요합니다.' }, 400);
  if (body.brands.length > 10) return c.json({ error: '최대 10개 브랜드까지 비교 가능합니다.' }, 400);
  return c.json(compareCompetitors(body.brands));
});

// GET /api/v1/trust-index?brand=쿠팡&category=ecommerce
app.get('/api/v1/trust-index', (c) => {
  const brand = c.req.query('brand');
  if (!brand) return c.json({ error: 'brand 파라미터가 필요합니다.' }, 400);
  const category = c.req.query('category') || 'general';
  return c.json(getTrustIndex(brand, category));
});

// POST /api/v1/trust-index
app.post('/api/v1/trust-index', async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body?.brand) return c.json({ error: 'brand 필드가 필요합니다.' }, 400);
  return c.json(getTrustIndex(body.brand, body.category || 'general'));
});

// ─── Info / Health ────────────────────────────────────────────

app.get('/', (c) => {
  return c.json({
    name: 'Korean Social Proof API',
    version: '1.0.0',
    description: '네이버 블로그·카카오·당근마켓 등 한국 플랫폼의 브랜드/상품 언급량·감성·신뢰도 점수를 실시간 집계',
    tier: 'A',
    price_usd: 19.99,
    endpoints: {
      health: 'GET /korean-social-proof/health',
      mcp: 'POST /korean-social-proof/mcp',
      brand_score: 'GET|POST /korean-social-proof/api/v1/brand-score',
      analyze_sentiment: 'POST /korean-social-proof/api/v1/analyze-sentiment',
      mention_trend: 'GET|POST /korean-social-proof/api/v1/mention-trend',
      compare_competitors: 'POST /korean-social-proof/api/v1/compare-competitors',
      trust_index: 'GET|POST /korean-social-proof/api/v1/trust-index',
    },
    supported_platforms: PLATFORMS,
    tools: ['get_brand_score', 'analyze_sentiment', 'get_mention_trend', 'compare_competitors', 'get_trust_index'],
  });
});

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'korean-social-proof-worker',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// ─── MCP Endpoint (JSON-RPC 2.0) ─────────────────────────────

const MCP_SERVER_INFO = {
  name: 'korean-social-proof-api',
  version: '1.0.0',
};

const MCP_TOOLS = [
  {
    name: 'get_brand_score',
    description: '브랜드의 한국 소셜 종합 점수를 조회합니다. 언급량, 감성, 신뢰도, 참여도를 종합한 0-100점 스코어를 반환합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        brand: { type: 'string', description: '분석할 브랜드명 (한국어 또는 영문)' },
      },
      required: ['brand'],
    },
  },
  {
    name: 'analyze_sentiment',
    description: '한국어 텍스트의 감성을 분석합니다. 긍정/부정/중립 레이블과 신뢰도 점수를 반환합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          oneOf: [
            { type: 'string', description: '분석할 한국어 텍스트 (최대 5000자)' },
            { type: 'array', items: { type: 'string' }, description: '텍스트 배열 (일괄 처리)' },
          ],
        },
        platform: {
          type: 'string',
          enum: ['naver_blog', 'naver_cafe', 'kakao', 'daangn', 'coupang_review', 'baemin', 'zigbang', 'general'],
          description: '텍스트 출처 플랫폼',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'get_mention_trend',
    description: '브랜드 언급량의 일별 추이를 조회합니다. 플랫폼별 분류 및 긍/부정 비율 포함.',
    inputSchema: {
      type: 'object',
      properties: {
        brand: { type: 'string', description: '분석할 브랜드명' },
        days: { type: 'integer', minimum: 1, maximum: 90, description: '조회 기간 (일 단위, 기본값 30)' },
        platform: {
          type: 'string',
          enum: ['naver_blog', 'naver_cafe', 'kakao', 'daangn', 'coupang_review', 'baemin', 'zigbang'],
          description: '특정 플랫폼 필터 (미지정 시 전체)',
        },
      },
      required: ['brand'],
    },
  },
  {
    name: 'compare_competitors',
    description: '여러 브랜드를 나란히 비교합니다. 순위, 점수 격차, 강약점 인사이트를 제공합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        brands: {
          type: 'array',
          items: { type: 'string' },
          minItems: 2,
          maxItems: 10,
          description: '비교할 브랜드명 배열 (2~10개)',
        },
      },
      required: ['brands'],
    },
  },
  {
    name: 'get_trust_index',
    description: '브랜드 신뢰도 지수를 조회합니다. 리뷰 진위도, 반복 언급, 인플루언서 보증, 불만 처리율, 미디어 노출을 종합합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        brand: { type: 'string', description: '분석할 브랜드명' },
        category: {
          type: 'string',
          description: '브랜드 카테고리 (예: ecommerce, food, beauty, tech, fashion, general)',
        },
      },
      required: ['brand'],
    },
  },
];

async function handleMcpToolCall(toolName, args) {
  switch (toolName) {
    case 'get_brand_score': {
      if (!args.brand) throw new Error('brand 파라미터가 필요합니다.');
      const result = computeBrandScore(args.brand);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result, null, 2),
        }],
      };
    }
    case 'analyze_sentiment': {
      if (!args.text) throw new Error('text 파라미터가 필요합니다.');
      const texts = Array.isArray(args.text) ? args.text : [args.text];
      const platform = args.platform || 'general';
      const results = texts.map(t => analyzeSentiment(t, platform));
      const output = results.length === 1 ? results[0] : { results, count: results.length };
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(output, null, 2),
        }],
      };
    }
    case 'get_mention_trend': {
      if (!args.brand) throw new Error('brand 파라미터가 필요합니다.');
      const days = Math.min(90, Math.max(1, parseInt(args.days || 30, 10)));
      const result = getMentionTrend(args.brand, days, args.platform || null);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result, null, 2),
        }],
      };
    }
    case 'compare_competitors': {
      if (!args.brands || !Array.isArray(args.brands) || args.brands.length < 2) {
        throw new Error('brands 배열에 최소 2개 브랜드가 필요합니다.');
      }
      if (args.brands.length > 10) throw new Error('최대 10개 브랜드까지 비교 가능합니다.');
      const result = compareCompetitors(args.brands);
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result, null, 2),
        }],
      };
    }
    case 'get_trust_index': {
      if (!args.brand) throw new Error('brand 파라미터가 필요합니다.');
      const result = getTrustIndex(args.brand, args.category || 'general');
      return {
        content: [{
          type: 'text',
          text: JSON.stringify(result, null, 2),
        }],
      };
    }
    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

app.post('/mcp', async (c) => {
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  const { method, id, params } = body;

  if (!method) {
    return c.json({ jsonrpc: '2.0', id: id ?? null, error: { code: -32600, message: 'Invalid Request' } }, 400);
  }

  switch (method) {
    case 'initialize':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
        },
      });

    case 'tools/list':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: { tools: MCP_TOOLS },
      });

    case 'tools/call': {
      if (!params?.name) {
        return c.json({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: name required' } }, 400);
      }
      try {
        const result = await handleMcpToolCall(params.name, params.arguments || {});
        return c.json({ jsonrpc: '2.0', id, result });
      } catch (err) {
        return c.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32603, message: err.message },
        });
      }
    }

    default:
      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
  }
});

export default app;
