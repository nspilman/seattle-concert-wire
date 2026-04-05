import SchemaBuilder from "@pothos/core";
import SimpleObjectsPlugin from "@pothos/plugin-simple-objects";
import { eq, and, gte, lte, asc, desc, inArray, like, sql, or } from "drizzle-orm";
import type { Database } from "../db/client";
import {
  events,
  venues,
  artists,
  sources,
  eventArtists,
  eventSources,
  eventFieldProvenance,
} from "../db/schema";

// ──── Context ────

export interface GraphQLContext {
  db: Database;
}

// ──── Builder ────

const builder = new SchemaBuilder<{ Context: GraphQLContext }>({
  plugins: [SimpleObjectsPlugin],
});

// ──── Object Types ────

const VenueType = builder.objectRef<typeof venues.$inferSelect>("Venue");
const ArtistType = builder.objectRef<typeof artists.$inferSelect>("Artist");
const EventType = builder.objectRef<typeof events.$inferSelect>("Event");
const SourceType = builder.objectRef<typeof sources.$inferSelect>("Source");
const FieldProvenanceType = builder.objectRef<
  typeof eventFieldProvenance.$inferSelect
>("FieldProvenance");

builder.objectType(VenueType, {
  fields: (t) => ({
    id: t.exposeInt("id"),
    name: t.exposeString("name"),
    slug: t.exposeString("slug"),
    address: t.string({ resolve: (v) => v.address ?? null, nullable: true }),
    city: t.exposeString("city"),
    latitude: t.float({ resolve: (v) => v.latitude ?? null, nullable: true }),
    longitude: t.float({ resolve: (v) => v.longitude ?? null, nullable: true }),
    createdAt: t.exposeString("createdAt"),
    events: t.field({
      type: [EventType],
      resolve: async (venue, _args, ctx) => {
        return ctx.db
          .select()
          .from(events)
          .where(eq(events.venueId, venue.id))
          .orderBy(asc(events.eventDate));
      },
    }),
    eventCount: t.int({
      resolve: async (venue, _args, ctx) => {
        const rows = await ctx.db
          .select()
          .from(events)
          .where(eq(events.venueId, venue.id));
        return rows.length;
      },
    }),
  }),
});

builder.objectType(ArtistType, {
  fields: (t) => ({
    id: t.exposeInt("id"),
    name: t.exposeString("name"),
    slug: t.exposeString("slug"),
    imageUrl: t.string({ resolve: (a) => a.imageUrl ?? null, nullable: true }),
    createdAt: t.exposeString("createdAt"),
    events: t.field({
      type: [EventType],
      resolve: async (artist, _args, ctx) => {
        const links = await ctx.db
          .select({ eventId: eventArtists.eventId })
          .from(eventArtists)
          .where(eq(eventArtists.artistId, artist.id));
        if (links.length === 0) return [];
        const eventIds = links.map((l) => l.eventId);
        return ctx.db
          .select()
          .from(events)
          .where(inArray(events.id, eventIds))
          .orderBy(asc(events.eventDate));
      },
    }),
    eventCount: t.int({
      resolve: async (artist, _args, ctx) => {
        const links = await ctx.db
          .select()
          .from(eventArtists)
          .where(eq(eventArtists.artistId, artist.id));
        return links.length;
      },
    }),
  }),
});

builder.objectType(SourceType, {
  fields: (t) => ({
    id: t.exposeInt("id"),
    name: t.exposeString("name"),
    priority: t.exposeInt("priority"),
    baseUrl: t.string({ resolve: (s) => s.baseUrl ?? null, nullable: true }),
    createdAt: t.exposeString("createdAt"),
  }),
});

builder.objectType(FieldProvenanceType, {
  fields: (t) => ({
    fieldName: t.exposeString("fieldName"),
    value: t.string({ resolve: (p) => p.value ?? null, nullable: true }),
    isWinner: t.boolean({ resolve: (p) => p.isWinner }),
    source: t.field({
      type: SourceType,
      resolve: async (prov, _args, ctx) => {
        const [source] = await ctx.db
          .select()
          .from(sources)
          .where(eq(sources.id, prov.sourceId));
        return source;
      },
    }),
    updatedAt: t.exposeString("updatedAt"),
  }),
});

builder.objectType(EventType, {
  fields: (t) => ({
    id: t.exposeInt("id"),
    title: t.exposeString("title"),
    eventDate: t.exposeString("eventDate"),
    startTime: t.string({
      resolve: (e) => e.startTime ?? null,
      nullable: true,
    }),
    eventUrl: t.string({
      resolve: (e) => e.eventUrl ?? null,
      nullable: true,
    }),
    description: t.string({
      resolve: (e) => e.description ?? null,
      nullable: true,
    }),
    imageUrl: t.string({
      resolve: (e) => e.imageUrl ?? null,
      nullable: true,
    }),
    createdAt: t.exposeString("createdAt"),
    updatedAt: t.exposeString("updatedAt"),
    venue: t.field({
      type: VenueType,
      resolve: async (event, _args, ctx) => {
        const [venue] = await ctx.db
          .select()
          .from(venues)
          .where(eq(venues.id, event.venueId));
        return venue;
      },
    }),
    artists: t.field({
      type: [ArtistType],
      resolve: async (event, _args, ctx) => {
        const links = await ctx.db
          .select({ artistId: eventArtists.artistId })
          .from(eventArtists)
          .where(eq(eventArtists.eventId, event.id));
        if (links.length === 0) return [];
        return ctx.db
          .select()
          .from(artists)
          .where(inArray(artists.id, links.map((l) => l.artistId)));
      },
    }),
    sources: t.field({
      type: [SourceType],
      resolve: async (event, _args, ctx) => {
        const links = await ctx.db
          .select({ sourceId: eventSources.sourceId })
          .from(eventSources)
          .where(eq(eventSources.eventId, event.id));
        if (links.length === 0) return [];
        return ctx.db
          .select()
          .from(sources)
          .where(inArray(sources.id, links.map((l) => l.sourceId)));
      },
    }),
    /** Field-level provenance: what each source contributed for each field */
    provenance: t.field({
      type: [FieldProvenanceType],
      args: {
        fieldName: t.arg.string({ required: false }),
        winnersOnly: t.arg.boolean({ required: false }),
      },
      resolve: async (event, args, ctx) => {
        const conditions = [eq(eventFieldProvenance.eventId, event.id)];
        if (args.fieldName) {
          conditions.push(eq(eventFieldProvenance.fieldName, args.fieldName));
        }
        if (args.winnersOnly) {
          conditions.push(eq(eventFieldProvenance.isWinner, true));
        }
        return ctx.db
          .select()
          .from(eventFieldProvenance)
          .where(and(...conditions));
      },
    }),
  }),
});

// ──── Queries ────

builder.queryType({
  fields: (t) => ({
    events: t.field({
      type: [EventType],
      args: {
        dateFrom: t.arg.string({ required: false }),
        dateTo: t.arg.string({ required: false }),
        venueSlug: t.arg.string({ required: false }),
        artistSlug: t.arg.string({ required: false }),
        limit: t.arg.int({ required: false }),
        offset: t.arg.int({ required: false }),
      },
      resolve: async (_root, args, ctx) => {
        const conditions = [];

        if (args.dateFrom) {
          conditions.push(gte(events.eventDate, args.dateFrom));
        }
        if (args.dateTo) {
          conditions.push(lte(events.eventDate, args.dateTo));
        }

        // Venue filter — need to find venue ID first
        if (args.venueSlug) {
          const [venue] = await ctx.db
            .select({ id: venues.id })
            .from(venues)
            .where(eq(venues.slug, args.venueSlug));
          if (!venue) return [];
          conditions.push(eq(events.venueId, venue.id));
        }

        // Artist filter — find events through junction table
        if (args.artistSlug) {
          const [artist] = await ctx.db
            .select({ id: artists.id })
            .from(artists)
            .where(eq(artists.slug, args.artistSlug));
          if (!artist) return [];

          const links = await ctx.db
            .select({ eventId: eventArtists.eventId })
            .from(eventArtists)
            .where(eq(eventArtists.artistId, artist.id));
          if (links.length === 0) return [];

          conditions.push(inArray(events.id, links.map((l) => l.eventId)));
        }

        let query = ctx.db
          .select()
          .from(events)
          .orderBy(asc(events.eventDate))
          .limit(args.limit ?? 50)
          .offset(args.offset ?? 0);

        if (conditions.length > 0) {
          query = query.where(and(...conditions)) as any;
        }

        return query;
      },
    }),

    event: t.field({
      type: EventType,
      nullable: true,
      args: { id: t.arg.int({ required: true }) },
      resolve: async (_root, args, ctx) => {
        const [event] = await ctx.db
          .select()
          .from(events)
          .where(eq(events.id, args.id));
        return event ?? null;
      },
    }),

    venues: t.field({
      type: [VenueType],
      resolve: async (_root, _args, ctx) => {
        return ctx.db.select().from(venues).orderBy(asc(venues.name));
      },
    }),

    venue: t.field({
      type: VenueType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: async (_root, args, ctx) => {
        const [venue] = await ctx.db
          .select()
          .from(venues)
          .where(eq(venues.slug, args.slug));
        return venue ?? null;
      },
    }),

    artists: t.field({
      type: [ArtistType],
      resolve: async (_root, _args, ctx) => {
        return ctx.db.select().from(artists).orderBy(asc(artists.name));
      },
    }),

    artist: t.field({
      type: ArtistType,
      nullable: true,
      args: { slug: t.arg.string({ required: true }) },
      resolve: async (_root, args, ctx) => {
        const [artist] = await ctx.db
          .select()
          .from(artists)
          .where(eq(artists.slug, args.slug));
        return artist ?? null;
      },
    }),

    sources: t.field({
      type: [SourceType],
      resolve: async (_root, _args, ctx) => {
        return ctx.db.select().from(sources).orderBy(asc(sources.name));
      },
    }),
  }),
});

// ──── Search ────

const SearchResultType = builder.simpleObject("SearchResult", {
  fields: (t) => ({
    events: t.field({ type: [EventType] }),
    artists: t.field({ type: [ArtistType] }),
    venues: t.field({ type: [VenueType] }),
  }),
});

builder.queryField("search", (t) =>
  t.field({
    type: SearchResultType,
    args: {
      query: t.arg.string({ required: true }),
      limit: t.arg.int({ required: false }),
    },
    resolve: async (_root, args, ctx) => {
      const q = args.query.trim();
      if (q.length === 0) {
        return { events: [], artists: [], venues: [] };
      }

      const maxResults = args.limit ?? 10;
      const pattern = `%${q}%`;

      // Search events by title
      const matchedEvents = await ctx.db
        .select()
        .from(events)
        .where(like(events.title, pattern))
        .orderBy(asc(events.eventDate))
        .limit(maxResults);

      // Search artists by name
      const matchedArtists = await ctx.db
        .select()
        .from(artists)
        .where(like(artists.name, pattern))
        .orderBy(asc(artists.name))
        .limit(maxResults);

      // Search venues by name
      const matchedVenues = await ctx.db
        .select()
        .from(venues)
        .where(like(venues.name, pattern))
        .orderBy(asc(venues.name))
        .limit(maxResults);

      // Also find events by matching artist name (through junction table)
      let artistEventIds: number[] = [];
      if (matchedArtists.length > 0) {
        const links = await ctx.db
          .select({ eventId: eventArtists.eventId })
          .from(eventArtists)
          .where(
            inArray(
              eventArtists.artistId,
              matchedArtists.map((a) => a.id)
            )
          );
        artistEventIds = links.map((l) => l.eventId);
      }

      // Also find events by matching venue name
      let venueEventIds: number[] = [];
      if (matchedVenues.length > 0) {
        const venueEvents = await ctx.db
          .select({ id: events.id })
          .from(events)
          .where(
            inArray(
              events.venueId,
              matchedVenues.map((v) => v.id)
            )
          );
        venueEventIds = venueEvents.map((e) => e.id);
      }

      // Merge event results: title matches + artist matches + venue matches
      const existingIds = new Set(matchedEvents.map((e) => e.id));
      const additionalIds = [
        ...artistEventIds,
        ...venueEventIds,
      ].filter((id) => !existingIds.has(id));

      if (additionalIds.length > 0) {
        const uniqueAdditionalIds = [...new Set(additionalIds)].slice(
          0,
          maxResults
        );
        const additionalEvents = await ctx.db
          .select()
          .from(events)
          .where(inArray(events.id, uniqueAdditionalIds))
          .orderBy(asc(events.eventDate));
        matchedEvents.push(...additionalEvents);
      }

      // Cap total events
      const cappedEvents = matchedEvents.slice(0, maxResults);

      return {
        events: cappedEvents,
        artists: matchedArtists,
        venues: matchedVenues,
      };
    },
  })
);

// ──── Analytics ────
import { registerAnalyticsTypes, registerAnalyticsQueries } from "./analytics-schema";
const analyticsTypes = registerAnalyticsTypes(builder);
registerAnalyticsQueries(builder, analyticsTypes);

export const schema = builder.toSchema();
