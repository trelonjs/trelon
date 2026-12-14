import type { StandardSchemaV1 } from "@standard-schema/spec";

/** A Standard Schema stand-in carrying only its input/output types; validate returns the canned output. */
export function mockSchema<TInput, TOutput = TInput>(
  output?: TOutput,
): StandardSchemaV1<TInput, TOutput> {
  return {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: () => ({ value: output as TOutput }),
      types: {
        input: undefined as unknown as TInput,
        output: undefined as unknown as TOutput,
      },
    },
  };
}
