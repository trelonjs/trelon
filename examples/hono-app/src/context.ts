import { createContext } from "@trelon/router";

export const context = createContext({
  request: () => ({
    requestId: crypto.randomUUID(),
  }),
});
