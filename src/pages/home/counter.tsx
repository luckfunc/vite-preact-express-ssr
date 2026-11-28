import { useState } from 'react';
import { defineIsland } from '../../islands/definition.js';

function Counter({ initialCount }: { initialCount: number }) {
  const [count, setCount] = useState(initialCount);
  return (
    <button type="button" onClick={() => setCount((current) => current + 1)}>
      Count: {count}
    </button>
  );
}

export const counterIsland = defineIsland('counter', Counter);
