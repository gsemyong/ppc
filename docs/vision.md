# Vision

This framework should let a product be described in one coherent TypeScript definition. The product
file should read like the app: slices, resources, UI, services, workflows, scenarios, runtime
capabilities, and local environments belong together because they describe one product surface from
different angles.

The core language stays small:

- `defineSlice` declares a reusable vertical product unit.
- `defineApp` composes slices into a runnable product.
- `resources` own durable state, commands, events, queries, presence, signals, and streams.
- `services` run lifecycle work in named runtimes.
- `workflows` and `activities` model durable coordination and side effects.
- `ui` owns platform components.
- `platforms` own app entrypoints such as Web routes.
- `vocabulary` and `scenarios` turn product behavior into executable specification.

The runtime should stay boring on purpose. Local development is one command, generated files are
temporary, storage and sync have one clear default path, and tests protect product semantics rather
than speculative infrastructure.

Future platforms and runtime shapes can grow from the type surface, but they should not make the
current code heavier. A concept earns a checked-in abstraction only when it is used by the app,
runtime, tests, or docs today.
