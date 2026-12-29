import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { absolute: "About us — bookloop" },
  description: "Meet the three friends behind bookloop, a little guide to finding bookshops and bookish events.",
};

export const viewport: Viewport = {
  themeColor: "#fff9ee",
};

export default function AboutPage() {
  return <>
    <section className="about-story" aria-labelledby="about-title">
      <div className="about-story-copy">
        <p className="eyebrow"><span className="eyebrow-dot"></span> Our story</p>
        <h1 id="about-title">A good bookshop is worth <span>finding.</span></h1>
        <p>We’re three friends who met at Carnegie Mellon and bonded over a shared love of reading. After graduation, we reunited in San Francisco, where wandering into bookstores became one of our favorite ways to spend the day.</p>
        <figure className="about-photo">
          <img src="/group_photo.jpg" alt="The three book-loving friends behind bookloop in San Francisco" />
          <figcaption>
            <span>Reunited in San Francisco</span>
          </figcaption>
        </figure>
        <p>The best bookstore visits gave us more than a book: a recommendation from someone who knew the shelves by heart, a conversation with another reader, or an event that brought people together around a story. We wanted to make those experiences easier to find, especially in a city you’re still getting to know.</p>
        <p className="about-signoff">Bookloop is our attempt to make those discoveries easier: a guide to independent bookshops and the events that bring readers together. Because sometimes finding your next favorite book also means finding your next favorite place.</p>
        <a className="primary-link" href="/index.html#cities">Find your next bookshop <span aria-hidden="true">↗</span></a>
      </div>
    </section>

  </>;
}
