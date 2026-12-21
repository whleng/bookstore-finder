// City cards and vibe vocabulary retained from legacy/index.html and legacy/prototype-data.js.
export const cities = {
  "singapore": {
    "name": "Singapore",
    "center": [
      1.3521,
      103.8198
    ],
    "zoom": 12,
    "code": "CITY 01 · ASIA",
    "icon": "",
    "caption": "Find your next little hideaway"
  },
  "new-york": {
    "name": "New York City",
    "center": [
      40.7128,
      -74.006
    ],
    "zoom": 12,
    "code": "CITY 02 · NORTH AMERICA",
    "icon": "",
    "caption": "Big city, tiny bookshop energy"
  },
  "chicago": {
    "name": "Chicago",
    "center": [
      41.8781,
      -87.6298
    ],
    "zoom": 11,
    "code": "CITY 03 · NORTH AMERICA",
    "icon": "",
    "caption": "A new favorite is around the corner"
  }
} as const;

export const categories = {
  "selection": [
    {
      "id": "used-books",
      "label": "Used books",
      "emoji": "♻️"
    },
    {
      "id": "sci-fi",
      "label": "Sci-fi & fantasy",
      "emoji": "🚀"
    },
    {
      "id": "romance",
      "label": "Romance",
      "emoji": "💌"
    },
    {
      "id": "local-authors",
      "label": "Local authors",
      "emoji": "✍️"
    },
    {
      "id": "art-design",
      "label": "Art & design",
      "emoji": "🎨"
    },
    {
      "id": "kids-books",
      "label": "Kids’ books",
      "emoji": "🧸"
    },
    {
      "id": "zines",
      "label": "Zines & small press",
      "emoji": "📰"
    }
  ],
  "atmosphere": [
    {
      "id": "cozy",
      "label": "Cozy",
      "emoji": "🧣"
    },
    {
      "id": "quiet",
      "label": "Quiet",
      "emoji": "🤫"
    },
    {
      "id": "bright",
      "label": "Bright",
      "emoji": "☀️"
    },
    {
      "id": "browse",
      "label": "Browse for hours",
      "emoji": "🌀"
    },
    {
      "id": "spacious",
      "label": "Room to roam",
      "emoji": "🌿"
    }
  ],
  "experience": [
    {
      "id": "staff-picks",
      "label": "Great staff picks",
      "emoji": "💬"
    },
    {
      "id": "events",
      "label": "Author events",
      "emoji": "🎤"
    },
    {
      "id": "book-club",
      "label": "Book clubs",
      "emoji": "👯"
    },
    {
      "id": "cafe",
      "label": "Café",
      "emoji": "☕"
    }
  ],
  "practical": [
    {
      "id": "budget",
      "label": "Budget-friendly",
      "emoji": "🪙"
    },
    {
      "id": "accessible",
      "label": "Access info",
      "emoji": "♿"
    },
    {
      "id": "open-late",
      "label": "Open late",
      "emoji": "🌙"
    }
  ]
} as const;

export type CityId = keyof typeof cities;
export type Category = keyof typeof categories;
export type CityShop = {
  id: string;
  city: CityId;
  name: string;
  address: string;
  neighborhood: string;
  location: [number | null, number | null];
  tags: Partial<Record<Category, string[]>>;
  href: string;
  sample: boolean;
};

export const categoryNames = {
  selection: "📚 Selection",
  atmosphere: "☁️ Atmosphere",
  experience: "✨ Experience",
  practical: "🧭 Practical",
} as const;
export const categoryIds = Object.keys(categories) as Category[];
export const cityIds = Object.keys(cities) as CityId[];

export function isCityId(value: string | null | undefined): value is CityId {
  return typeof value === "string" && cityIds.some(id => id === value);
}
