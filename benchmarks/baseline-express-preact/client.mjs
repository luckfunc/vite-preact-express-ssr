import { h, hydrate } from 'preact';
import { AboutPage, HomePage } from './shared/pages.mjs';

const root = document.getElementById('app');
const initial = window.__INITIAL_DATA__ || { page: 'home', props: {} };

if (root) {
  const Component = initial.page === 'about' ? AboutPage : HomePage;
  hydrate(h(Component, initial.props), root);
}
