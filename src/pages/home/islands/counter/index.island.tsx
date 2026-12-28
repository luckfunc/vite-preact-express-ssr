import { useState } from 'preact/hooks';
import islandId from 'virtual:island-id';
import { defineIsland } from '../../../../runtime/define-island.js';
import './style.less';

export interface CounterProps {
  initialCount: number;
}

function Counter({ initialCount }: CounterProps) {
  const [count, setCount] = useState(initialCount);
  return (
    <button
      type="button"
      className="counter-button"
      onClick={() => setCount((current) => current + 1)}
    >
      Count: {count}
    </button>
  );
}

export default defineIsland(islandId, Counter);
