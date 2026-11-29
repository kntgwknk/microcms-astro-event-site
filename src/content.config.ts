import { defineCollection } from "astro:content";
import { eventsLoader } from "./lib/events-loader";

export const collections = {
  events: defineCollection({ loader: eventsLoader() }),
};
