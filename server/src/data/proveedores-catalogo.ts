// Provider catalog served by /api/model-config. Kept as a TS module (not a .json read at
// runtime) so the desktop esbuild bundle and tsc output always include it.
// A price [a, b] is a range. DeepSeek uses [off-peak, peak] (peak: Mon–Fri 01:00–04:00
// and 06:00–10:00 UTC). OpenAI and xAI use [standard, long context].
// Verified against the official pricing pages on 2026-12-05.
export const catalog = [
  {
    "id": "openai",
    "name": "OpenAI",
    "baseUrl": "https://api.openai.com/v1",
    "pricingUrl": "https://developers.openai.com/api/docs/pricing",
    "models": [
      {
        "id": "gpt-6.2-sol",
        "input": [2, 4],
        "output": [10, 15]
      },
      {
        "id": "gpt-6.2-astra",
        "input": [8, 16],
        "output": [40, 60]
      }
    ]
  },
  {
    "id": "anthropic",
    "name": "Anthropic · Claude",
    "baseUrl": "https://api.anthropic.com/v1",
    "pricingUrl": "https://platform.claude.com/docs/en/about-claude/pricing",
    "models": [
      {
        "id": "claude-sonnet-5-5",
        "input": 2,
        "output": 10
      },
      {
        "id": "claude-opus-5-5",
        "input": 4,
        "output": 20
      }
    ]
  },
  {
    "id": "deepseek",
    "name": "DeepSeek",
    "baseUrl": "https://api.deepseek.com",
    "pricingUrl": "https://api-docs.deepseek.com/quick_start/pricing/",
    "models": [
      {
        "id": "deepseek-flash",
        "input": [
          0.15,
          0.3
        ],
        "output": [
          0.6,
          1.2
        ]
      },
      {
        "id": "deepseek-v4-pro",
        "input": [
          0.66,
          1.32
        ],
        "output": [
          1.98,
          3.96
        ]
      }
    ]
  },
  {
    "id": "xai",
    "name": "xAI · Grok",
    "baseUrl": "https://api.x.ai/v1",
    "pricingUrl": "https://docs.grok.com/developers/models",
    "models": [
      {
        "id": "grok-4.7",
        "input": [2, 4],
        "output": [6, 12]
      }
    ]
  },
  {
    "id": "moonshot",
    "name": "Moonshot AI · Kimi",
    "baseUrl": "https://api.moonshot.ai/v1",
    "pricingUrl": "https://platform.kimi.ai/",
    "models": [
      {
        "id": "kimi-k3.1-pro",
        "input": 2,
        "output": 10
      },
      {
        "id": "kimi-k3",
        "input": 3,
        "output": 15
      }
    ]
  },
  {
    "id": "zhipu",
    "name": "Zhipu · GLM",
    "baseUrl": "https://api.z.ai/api/paas/v4",
    "pricingUrl": "https://docs.z.ai/guides/overview/pricing",
    "builtinPlatform": "zhipu",
    "models": [
      {
        "id": "glm-4.7-flash",
        "input": 0,
        "output": 0
      },
      {
        "id": "glm-5.3",
        "input": 1.4,
        "output": 4.4
      }
    ]
  },
  {
    "id": "google",
    "name": "Google · Gemini",
    "baseUrl": "https://generativelanguage.googleapis.com/v1beta/openai",
    "pricingUrl": "https://aistudio.google.com/docs/pricing",
    "builtinPlatform": "google",
    "models": [
      {
        "id": "gemini-3.1-flash-lite",
        "input": 0.25,
        "output": 1.5,
        "freeTier": true
      },
      {
        "id": "gemini-4-hydrogen",
        "input": 1.5,
        "output": 7.5,
        "freeTier": true
      }
    ]
  }
];
