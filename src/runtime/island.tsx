import type { HydrateStrategy, IslandDefinition } from './define-island.js';

interface IslandProps<Props extends object> {
  of: IslandDefinition<Props>;
  props: NoInfer<Props>;
  hydrate?: HydrateStrategy;
}

export function Island<Props extends object>(props: IslandProps<Props>) {
  const { of, props: componentProps, hydrate = 'load' } = props;
  const { name, Component } = of;

  return (
    <div data-island={name} data-hydrate={hydrate} data-props={JSON.stringify(componentProps)}>
      <Component {...componentProps} />
    </div>
  );
}
