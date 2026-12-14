import type {
  ContextDefinition,
  NotFoundHandler,
  OnErrorHandler,
  ResponseOptions,
  Simplify,
  TrelonAppOptions,
  TrelonDefinition,
} from "./types.js";

export class TrelonBuilder<TContext = {}> implements TrelonDefinition<TContext> {
  readonly _context?: TContext;
  declare readonly $Infer: {
    Context: TContext;
  };
  public readonly options: TrelonAppOptions<any>;

  constructor(options?: TrelonAppOptions<any>) {
    this.options = options ? { ...options } : {};
  }

  // Builders are immutable so a reused builder never leaks state into the builders derived from it.
  private withOptions(patch: Partial<TrelonAppOptions<any>>): TrelonBuilder<TContext> {
    return new TrelonBuilder<TContext>({ ...this.options, ...patch });
  }

  basePath(path: string): TrelonBuilder<TContext> {
    return this.withOptions({ basePath: path });
  }

  response(options: ResponseOptions): TrelonBuilder<TContext> {
    return this.withOptions({ response: { ...this.options.response, ...options } });
  }

  context<
    TBoot extends Record<string, unknown> = {},
    TRequest extends Record<string, unknown> = {},
  >(ctxDef: ContextDefinition<TBoot, TRequest>): TrelonBuilder<Simplify<TBoot & TRequest>> {
    return this.withOptions({ context: ctxDef }) as unknown as TrelonBuilder<
      Simplify<TBoot & TRequest>
    >;
  }

  notFound(fn: NotFoundHandler<TContext>): TrelonBuilder<TContext> {
    return this.withOptions({ notFound: fn });
  }

  onError(fn: OnErrorHandler): TrelonBuilder<TContext> {
    return this.withOptions({ onError: fn });
  }
}

export function defineTrelon<TContext = {}>(
  options?: TrelonAppOptions<TContext>,
): TrelonBuilder<TContext> {
  return new TrelonBuilder<TContext>(options);
}
