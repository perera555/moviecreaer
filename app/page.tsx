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

export default function Home() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Logo />
        <nav className="flex items-center gap-2">
          <ThemeToggle />
          <ButtonLink href="/login" variant="ghost">
            Sign in
          </ButtonLink>
          <ButtonLink href="/register">Get started</ButtonLink>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        <section className="py-16 sm:py-24">
          <p className="mb-4 text-sm font-medium text-brand">AI movie, animation &amp; advertising production</p>
          <h1 className="max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            From an idea to a finished film, one scene at a time.
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-muted">
            Three dedicated studios, an AI Creative Director that plans your production with you, and a professional
            multitrack editor to finish it. No video-production experience needed.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/register">Create your account</ButtonLink>
            <ButtonLink href="#studios" variant="secondary">
              Explore the studios
            </ButtonLink>
          </div>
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
                className="flex flex-col rounded-2xl border border-border bg-surface p-6"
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
              <li key={title} className="rounded-2xl border border-border bg-surface p-5">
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
