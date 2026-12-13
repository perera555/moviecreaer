import { ButtonLink, Logo } from "@/src/components/ui";
import { ThemeToggle } from "@/src/components/theme-toggle";

const studios = [
  {
    name: "Live-Action Movie Studio",
    accent: "var(--live)",
    tag: "Photorealistic",
    body: "Realistic characters, locations, lighting and camera work. Generated scene by scene, then assembled into a film. Clearly labelled as AI-generated.",
    points: ["Drama, action, thriller, documentary and more", "Character references from consented photos", "Cinematic camera directions"],
  },
  {
    name: "Cartoon & Animation Studio",
    accent: "var(--anim)",
    tag: "Animated",
    body: "2D and 3D cartoons, anime-inspired and storybook styles, motion graphics, explainers and animated logos. You pick the style before generation.",
    points: ["Consistent character profiles", "Storyboards and scene-by-scene control", "Never mixed with live-action unless you ask"],
  },
  {
    name: "Advertisement Studio",
    accent: "var(--ads)",
    tag: "For brands",
    body: "Product, hotel, restaurant, property, fashion and corporate ads. Upload your logo or product photo, and the AI Creative Director plans the campaign.",
    points: ["Your logo is preserved exactly", "No invented product claims", "Live-action, animated or mixed style"],
  },
];

const steps = [
  ["Describe or upload", "Type an idea, or upload a logo, product photo or reference image."],
  ["Review the plan", "The AI Creative Director drafts the concept, script and storyboard."],
  ["Approve the cost", "You see the estimated credits and approve them. Nothing is spent automatically."],
  ["Generate and edit", "Scenes land on a multitrack timeline. Trim, reorder, regenerate and add audio."],
  ["Export", "Render MP4 in 16:9, 9:16, 1:1 or 4:5 for YouTube, Reels or TikTok."],
];

/** Decorative 3D scene: one floating "screen" per studio, stacked in depth. Pure CSS. */
function StudioScene() {
  const screens = [
    { label: "Advertisement", accent: "var(--ads)", z: -140, x: 70, y: -60 },
    { label: "3D Animation", accent: "var(--anim)", z: -40, x: 30, y: -20 },
    { label: "Live-Action", accent: "var(--live)", z: 60, x: -10, y: 20 },
  ];
  return (
    <div className="scene relative mx-auto hidden h-80 w-full max-w-md sm:block" aria-hidden="true">
      <div className="scene-rig h-56 w-80 translate-x-8 translate-y-10">
        {screens.map((s) => (
          <div
            key={s.label}
            className="scene-screen"
            style={{ transform: `translate3d(${s.x}px, ${s.y}px, ${s.z}px)`, borderTop: `3px solid ${s.accent}` }}
          >
            <div
              className="flex h-[70%] items-center justify-center"
              style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${s.accent} 35%, transparent), transparent 75%)` }}
            >
              <span
                className="flex size-12 items-center justify-center rounded-full"
                style={{ background: s.accent, boxShadow: `0 10px 30px -6px ${s.accent}` }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="var(--bg)">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
            </div>
            <div className="flex flex-col gap-2 p-3">
              <span className="text-xs font-semibold" style={{ color: s.accent }}>
                {s.label}
              </span>
              {/* mini timeline */}
              <div className="flex gap-1">
                {[38, 22, 30, 10].map((w, i) => (
                  <span key={i} className="h-1.5 rounded-full" style={{ width: `${w}%`, background: s.accent, opacity: 0.35 + i * 0.15 }} />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <ButtonLink href="/admin-login" variant="ghost">
            🛡 Admin login
          </ButtonLink>
          <ButtonLink href="/login" variant="ghost">
            Sign in
          </ButtonLink>
          <ButtonLink href="/register">Get started</ButtonLink>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        <section className="relative grid items-center gap-12 overflow-hidden py-16 sm:py-24 lg:grid-cols-2">
          <div className="stage-floor" aria-hidden="true" />
          <div className="relative">
            <p className="mb-4 text-sm font-medium text-brand">AI movie, animation &amp; advertising production</p>
            <h1 className="text-3d max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
              From an idea to a finished film, one scene at a time.
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-muted">
              Three dedicated studios, an AI Creative Director that plans your production with you, and a professional
              multitrack editor to finish it. No video-production experience needed.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/register" className="depth">
                Create your account
              </ButtonLink>
              <ButtonLink href="#studios" variant="secondary">
                Explore the studios
              </ButtonLink>
            </div>
          </div>
          <StudioScene />
        </section>

        <section id="studios" aria-labelledby="studios-h" className="py-12">
          <h2 id="studios-h" className="text-2xl font-semibold tracking-tight">
            Three separate studios
          </h2>
          <p className="mt-2 text-muted">Each studio has its own workflow, so a realistic movie is never swapped for a cartoon.</p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {studios.map((s) => (
              <article
                key={s.name}
                className="card-3d flex flex-col rounded-2xl border border-border bg-surface p-6"
                style={{ borderTop: `3px solid ${s.accent}` }}
              >
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: s.accent }}>
                  {s.tag}
                </span>
                <h3 className="mt-2 text-lg font-semibold">{s.name}</h3>
                <p className="mt-2 text-sm text-muted">{s.body}</p>
                <ul className="mt-4 space-y-1.5 text-sm">
                  {s.points.map((p) => (
                    <li key={p} className="flex gap-2">
                      <span aria-hidden="true" style={{ color: s.accent }}>
                        ●
                      </span>
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="how-h" className="py-12">
          <h2 id="how-h" className="text-2xl font-semibold tracking-tight">
            How a production works
          </h2>
          <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {steps.map(([title, body], i) => (
              <li key={title} className="card-3d rounded-2xl border border-border bg-surface p-5">
                <span className="font-mono text-xs text-muted">0{i + 1}</span>
                <h3 className="mt-1 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="py-12">
          <div className="rounded-2xl border border-border bg-surface-2 p-6 text-sm text-muted">
            <strong className="text-text">Responsible AI.</strong> Everything CINEFORGE AI produces is AI-generated and
            labelled that way. Using a real person&apos;s likeness or voice needs that person&apos;s documented consent.
            Uploaded logos, music and media need your confirmation that you hold the rights.
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-sm text-muted sm:px-6">
          <span>CINEFORGE AI</span>
          <span>Legal documents are being prepared and will be published after legal review.</span>
        </div>
      </footer>
    </div>
  );
}
