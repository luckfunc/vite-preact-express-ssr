import type { HomeProps } from '../../../shared/pages/home.js';
import Header from '../../components/header/index.js';
import { Island } from '../../runtime/island.js';
import Footer from './components/footer/index.js';
import Sidebar from './components/sidebar/index.js';
import Counter from './islands/counter/index.island.js';
import './style.less';

export default function HomePage({ initialCount }: HomeProps) {
  return (
    <div className="home-page">
      <Header />
      <main className="main-content">
        <Sidebar />
        <div className="content">
          <p>Vite Express Tsx Demo</p>
          <Island of={Counter} props={{ initialCount }} />
        </div>
      </main>
      <Footer />
    </div>
  );
}
