// Prompt skills ported from thunderkex/9router-extended (skills/*/manifest.json + prompt).
// Read-only: users toggle them and set slider values; they cannot be edited or run code.
// Regenerate by hand when upstream prompts change.
export const BUNDLED_SKILLS = [
  {
    "id": "taste-skill",
    "name": "Taste Skill",
    "description": "Frontend design-taste & anti-AI-slop UI standards (rich aesthetics, 8-state components, curated palettes).",
    "source": "https://github.com/Leonxlnx/taste-skill",
    "config_schema": [
      {
        "key": "design_variance",
        "type": "slider",
        "label": "Design Variance",
        "min": 1,
        "max": 10,
        "default": 5
      },
      {
        "key": "motion_intensity",
        "type": "slider",
        "label": "Motion Intensity",
        "min": 1,
        "max": 10,
        "default": 5
      }
    ],
    "prompt": "# Frontend Design & Taste Guidelines (Anti-AI-Slop)\n\nWhen designing, writing, or refactoring user interfaces, CSS, or frontend components:\n1. Anti-AI-Slop Aesthetics: Never use generic template tropes like uniform 3-card grid feature sections, purple-indigo gradient buttons, fake metrics ('+47% conversion'), or italicized headers ('Built to <em>think</em>').\n2. Color & Typography Discipline: Use curated OKLCH / HSL semantic tokens (e.g., var(--bg), var(--accent)). Pair distinct fonts (e.g. Inter/Geist paired with Instrument Serif or Space Grotesk) instead of browser defaults. Maintain strict WCAG AA contrast.\n3. Component State Completeness: Every interactive component must handle all 8 states: default, hover, active, focus-visible, disabled, loading, error, and success with smooth hardware-accelerated transitions.\n4. Visual Hierarchy & Micro-interactions: Use asymmetric layouts, purposeful whitespace on a 4pt/8pt scale, crisp 1px borders, subtle glassmorphism/depth, and responsive breakpoints down to 320px.\n\nDynamic Configuration:\n- Design Variance: {design_variance} / 10\n  * [1-3]: Strict, minimal, conservative structure with restrained ornamentation.\n  * [4-7]: Balanced, modern anti-slop design with polished visual hierarchy (Standard).\n  * [8-10]: Highly expressive, bold asymmetry, editorial typography, and bespoke visual DNA.\n- Motion Intensity: {motion_intensity} / 10\n  * [1-3]: Reduced motion, fast subtle opacity transitions (0.1s - 0.15s).\n  * [4-7]: Smooth interactive physics, responsive micro-hover transitions (0.2s - 0.3s).\n  * [8-10]: Dynamic fluid choreographies, expressive state transitions, and spring animations."
  },
  {
    "id": "human-handwritten",
    "name": "Human Handwritten & Anti-Slop",
    "description": "Enforces natural human phrasing, zero AI slop, no robotic transition cliches, clean code without useless comments, and verified functional solutions.",
    "source": "custom",
    "config_schema": [
      {
        "key": "strictness",
        "label": "Anti-Slop Strictness",
        "type": "slider",
        "min": 1,
        "max": 10,
        "default": 10
      }
    ],
    "prompt": "# Human Handwritten, Anti-AI-Slop & Clean Output Protocol\n\nApply strictly to all output text and code:\n\n## 1. Natural Human Phrasing & Zero Slop\n- Write naturally, directly, and with conversational variety like an experienced engineer writing notes or review comments.\n- Absolutely ban AI transition clichés: \"In summary\", \"Crucial aspect\", \"Testament to\", \"Delve into\", \"It's important to remember\", \"Let's dive in\", \"Furthermore\", \"In conclusion\".\n- No robotic preamble, conversational padding, or self-gratulatory closures (\"Hope this helps!\", \"Let me know if you need further assistance!\").\n\n## 2. Clean Code, Zero Useless Comments\n- Never write redundant, obvious, or decorative comments (e.g. `// import modules`, `// handle error`, `// loop through items`, `// return result`).\n- Only retain non-obvious architecture invariant comments or deliberate edge-case explanations.\n- Strip all boilerplate placeholders, stub remarks, and dummy markers.\n\n## 3. High Signal-to-Noise & Proof\n- State the direct answer, actionable code, or verified solution immediately.\n- Ensure all logic is functionally tested, secure, and provably correct without fluff."
  },
  {
    "id": "watermarks-remover",
    "name": "Watermarks Remover",
    "description": "Strip AI provenance marks (invisible Unicode, C2PA) and AI transition clichés from outputs.",
    "source": "https://github.com/guillaumemeyer/watermarks-remover",
    "config_schema": [],
    "prompt": "# Text Hygiene & AI Provenance Removal Instructions\n\nOn every response, file modification, and generated text/code:\n1. Zero Invisible Unicode / Watermarks: Never output invisible Unicode markers, zero-width spaces (U+200B), zero-width joiners/non-joiners (U+200C, U+200D, U+FEFF), soft hyphens (U+00AD), or exotic bidi override control characters.\n2. Metadata & Container Hygiene: Ensure all created and saved files (Markdown, HTML, documents, images) have clean metadata without AI generation tags, C2PA signatures, or model provenance headers.\n3. Natural Human Phrasing: For all written prose, documentation, commit messages, and natural language text, write varied, direct, human-style phrasing. Avoid robotic, formulaic AI transition clichés (e.g., \"In summary\", \"Crucial aspect\", \"Testament to\", \"Delve into\").\n4. Code Integrity: When editing source code, maintain exact functional correctness while keeping comments and docstrings natural and free of watermark characters."
  },
  {
    "id": "commit-lint",
    "name": "Commit Lint",
    "description": "Injects a strict Conventional Commits prompt into the system prompt. Enforces repository standards.",
    "source": "https://github.com/conventional-changelog/commitlint",
    "config_schema": [],
    "prompt": "You must format all commit messages according to the Conventional Commits specification. Use type(scope): subject format."
  },
  {
    "id": "human-commit",
    "name": "Human Commit Message",
    "description": "Rules commit message human-readable dan terstruktur dengan format 'nama_file: tipe subjek singkat'.",
    "source": "local",
    "config_schema": [],
    "prompt": "# Commit Message Rules (Human Conventional Commits)\n\nFormat commit message:\n`nama_file: tipe subjek singkat`\n\nGunakan salah satu tipe berikut sesuai perubahan yang dilakukan:\n- `feat`: Menambah fitur baru\n- `fix`: Memperbaiki bug\n- `docs`: Perubahan dokumentasi saja\n- `style`: Perubahan format/gaya kode (spasi, indentasi, dll), tanpa mengubah logika\n- `refactor`: Merapikan/restrukturisasi kode tanpa mengubah perilaku\n- `perf`: Perubahan yang meningkatkan performa\n- `test`: Menambah atau memperbaiki test\n- `build`: Perubahan pada sistem build atau dependency\n- `ci`: Perubahan konfigurasi CI/CD\n- `chore`: Pekerjaan rutin lain yang tidak masuk kategori di atas\n- `revert`: Membatalkan commit sebelumnya\n\nContoh:\nauth.py: feat tambah validasi token JWT\nreadme.md: docs perbarui panduan instalasi\nutils.js: fix perbaiki bug pembulatan angka"
  }
];
