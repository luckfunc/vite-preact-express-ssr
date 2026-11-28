import { useState } from 'preact/hooks';
import { defineIsland } from '../../../../runtime/define-island.js';
import './style.less';

export interface CounterProps {
  initialCount: number;
}

function Counter({ initialCount }: CounterProps) {
  const [count, setCount] = useState(initialCount);
  return (
    <button type="button" onClick={() => setCount((current) => current + 1)}>
      Count: {count}
    </button>
  );
}

export const counterIsland = defineIsland('home-counter', Counter);
