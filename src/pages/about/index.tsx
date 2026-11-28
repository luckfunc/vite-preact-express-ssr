import Header from '../../components/header/index.js';
import './style.less';

export default function AboutPage() {
  return (
    <div className="about-page">
      <Header />
      <main className="about-content">
        <h1>About Us</h1>
        <p>
          This is a demonstration of a Server-Side Rendered (SSR) application built with Vite,
          React, TypeScript, and Express.
        </p>
        <p>
          This page is rendered statically on the server without client-side React hydration,
          keeping the browser bundle minimal.
        </p>
        <a href="/" className="home-link">
          Go back to Home
        </a>
      </main>
    </div>
  );
}
