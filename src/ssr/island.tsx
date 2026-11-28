import { useId } from 'react';
import { renderToString } from 'react-dom/server';
import type { IslandDefinition } from '../islands/definition.js';

export function Island<Props extends object>({
  of: { name, Component },
  props,
}: {
  of: IslandDefinition<Props>;
  props: NoInfer<Props>;
}) {
  // Render each island as its own React root so useId matches during hydration.
  const identifierPrefix = `island-${useId()}-`;
  const markup = renderToString(<Component {...props} />, { identifierPrefix });
  const json = JSON.stringify(props).replace(/</g, '\\u003c');
  return (
    <>
      <div
        data-island={name}
        data-island-prefix={identifierPrefix}
        dangerouslySetInnerHTML={{ __html: markup }}
      />
      <script
        type="application/json"
        data-island-props=""
        dangerouslySetInnerHTML={{ __html: json }}
      />
    </>
  );
}
