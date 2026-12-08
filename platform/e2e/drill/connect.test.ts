import { describe } from "vitest";
import { eventsDrill } from "./events.ts";

describe("drill: connect stopped", () => eventsDrill("connect"));
