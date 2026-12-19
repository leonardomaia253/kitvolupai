export default function App() {
  return (
    <main>
      <section className="introduction" aria-labelledby="introduction-title">
        <div className="introduction-content">
          <a className="announcement" href="https://ui.shadcn.com/docs/changelog">
            Trace, Code Block and AI Elements
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </a>
          <h1 id="introduction-title">The Foundation for your Design System</h1>
          <p>Composable, accessible components with thoughtful defaults. Build your own component library with code you can customize, extend, and make your own.</p>
          <div className="actions">
            <a className="button primary" href="https://ui.shadcn.com/docs/installation">Get Started</a>
            <a className="button secondary" href="https://ui.shadcn.com/docs/components">View Components</a>
          </div>
        </div>
      </section>
    </main>
  );
}
