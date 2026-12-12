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

  basePath(path: string): this {
    this.options.basePath = path;
    return this;
  }

  response(options: ResponseOptions): this {
    this.options.response = { ...this.options.response, ...options };
    return this;
  }

  context<
    TBoot extends Record<string, unknown> = {},
    TRequest extends Record<string, unknown> = {},
  >(ctxDef: ContextDefinition<TBoot, TRequest>): TrelonBuilder<Simplify<TBoot & TRequest>> {
    this.options.context = ctxDef;
    return this as unknown as TrelonBuilder<Simplify<TBoot & TRequest>>;
  }

  notFound(fn: NotFoundHandler<TContext>): this {
    this.options.notFound = fn;
    return this;
  }

  onError(fn: OnErrorHandler): this {
    this.options.onError = fn;
    return this;
  }
}

export function defineTrelon<TContext = {}>(
  options?: TrelonAppOptions<TContext>,
): TrelonBuilder<TContext> {
  return new TrelonBuilder<TContext>(options);
}
