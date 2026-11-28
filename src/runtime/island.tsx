import type { IslandDefinition } from './define-island.js';

export function Island<Props extends object>({
  of: { name, Component },
  props,
}: {
  of: IslandDefinition<Props>;
  props: NoInfer<Props>;
}) {
  const json = JSON.stringify(props).replace(/</g, '\\u003c');
  return (
    <>
      <div data-island={name}>
        <Component {...props} />
      </div>
      <script
        type="application/json"
        data-island-props=""
        dangerouslySetInnerHTML={{ __html: json }}
      />
    </>
  );
}
