// Original hero markup and SVG paths from legacy/index.html.
export default function DirectoryHero() {
  return (
  <section className="hero" aria-labelledby="page-title">
    <div className="intro">
      <p className="eyebrow"><span className="eyebrow-dot"></span> Your little guide to bookshop-hopping</p>
      <h1 id="page-title">Find your next<br /><span>bookshop.</span></h1>
      <p className="intro-copy">Pick a city and find a new favorite place to get lost for a while.</p>
      <a className="primary-link" href="#cities">Pick your city <span aria-hidden="true">↓</span></a>
      <p className="hero-footnote">Starting in 3 book-loving cities</p>
    </div>
    <div className="hero-art" aria-hidden="true">

      <svg className="hero-book-illustration" viewBox="0 0 360 260" role="presentation">
        <path className="hero-book-shadow" d="M68 204h220v12H68z" />
        <g className="hero-stack-book hero-stack-book-bottom">
          <path className="hero-stack-shell" d="M64 158q0-9 10-9h215q10 0 10 9v35q0 9-10 9H74q-10 0-10-9Z" />
          <path className="hero-stack-pages" d="M274 151h15q10 0 10 9v31q0 9-10 9h-15Z" />
          <path className="hero-stack-spine-mark" d="M84 167v19m7-19v19" />
          <text className="hero-stack-lettering" x="190" y="182" textAnchor="middle">BOOKSHOP HOPPING</text>
        </g>
        <g className="hero-stack-book hero-stack-book-middle">
          <path className="hero-stack-shell" d="M54 114q0-9 10-9h215q10 0 10 9v35q0 9-10 9H64q-10 0-10-9Z" />
          <path className="hero-stack-pages" d="M264 107h15q10 0 10 9v31q0 9-10 9h-15Z" />
          <path className="hero-stack-spine-mark" d="M74 123v19m7-19v19" />
          <text className="hero-stack-lettering" x="180" y="138" textAnchor="middle">JUST ONE MORE</text>
        </g>
        <g className="hero-stack-book hero-stack-book-top">
          <path className="hero-stack-shell" d="M68 70q0-9 10-9h215q10 0 10 9v35q0 9-10 9H78q-10 0-10-9Z" />
          <path className="hero-stack-pages" d="M278 63h15q10 0 10 9v31q0 9-10 9h-15Z" />
          <path className="hero-stack-spine-mark" d="M88 79v19m7-19v19" />
          <text className="hero-stack-lettering" x="184" y="94" textAnchor="middle">STAY IN THE LOOP</text>
          <path className="hero-stack-bookmark" d="M249 62h13v30l-6-5-7 5Z" />
        </g>
        <path className="hero-book-spark" d="M310 61v14m-7-7h14M45 124v12m-6-6h12" />
      </svg>
      <span className="art-note">meet me<br />at the bookshop ↗</span>
    </div>
  </section>
  );
}
