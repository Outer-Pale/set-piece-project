import { describe } from "vitest";
import { eventsDrill } from "./events.ts";

describe("drill: kafka stopped", () => eventsDrill("kafka"));
