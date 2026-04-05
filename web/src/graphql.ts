const GRAPHQL_URL = "/graphql";

export async function gql<T = any>(
  query: string,
  variables?: Record<string, any>
): Promise<T> {
  const res = await fetch(GRAPHQL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) {
    throw new Error(json.errors.map((e: any) => e.message).join(", "));
  }
  return json.data;
}

// ──── Queries ────

export const EVENTS_QUERY = `
  query Events($dateFrom: String, $dateTo: String, $venueSlug: String, $artistSlug: String, $limit: Int) {
    events(dateFrom: $dateFrom, dateTo: $dateTo, venueSlug: $venueSlug, artistSlug: $artistSlug, limit: $limit) {
      id
      title
      eventDate
      startTime
      eventUrl
      imageUrl
      venue {
        id
        name
        slug
        city
      }
      artists {
        id
        name
        slug
      }
    }
  }
`;

export const EVENT_QUERY = `
  query Event($id: Int!) {
    event(id: $id) {
      id
      title
      eventDate
      startTime
      eventUrl
      description
      imageUrl
      venue {
        id
        name
        slug
        city
        address
        latitude
        longitude
      }
      artists {
        id
        name
        slug
        imageUrl
      }
      sources {
        id
        name
        priority
      }
      provenance {
        fieldName
        value
        isWinner
        source {
          id
          name
          priority
        }
      }
    }
  }
`;

export const VENUES_QUERY = `
  query Venues {
    venues {
      id
      name
      slug
      city
      eventCount
    }
  }
`;

export const VENUE_QUERY = `
  query Venue($slug: String!) {
    venue(slug: $slug) {
      id
      name
      slug
      city
      address
      latitude
      longitude
      events {
        id
        title
        eventDate
        startTime
        eventUrl
        artists {
          id
          name
          slug
        }
      }
    }
  }
`;

export const ARTISTS_QUERY = `
  query Artists {
    artists {
      id
      name
      slug
      imageUrl
      eventCount
    }
  }
`;

export const ARTIST_QUERY = `
  query Artist($slug: String!) {
    artist(slug: $slug) {
      id
      name
      slug
      imageUrl
      events {
        id
        title
        eventDate
        startTime
        eventUrl
        venue {
          id
          name
          slug
          city
        }
      }
    }
  }
`;

// ──── Search Query ────

export const SEARCH_QUERY = `
  query Search($query: String!, $limit: Int) {
    search(query: $query, limit: $limit) {
      events {
        id
        title
        eventDate
        startTime
        eventUrl
        imageUrl
        venue {
          id
          name
          slug
          city
        }
        artists {
          id
          name
          slug
        }
      }
      artists {
        id
        name
        slug
        imageUrl
        eventCount
      }
      venues {
        id
        name
        slug
        city
        eventCount
      }
    }
  }
`;

// ──── Analytics Queries ────

export const ANALYTICS_SUMMARY_QUERY = `
  query AnalyticsSummary {
    analyticsSummary {
      totalEvents
      totalVenues
      totalArtists
      totalSources
      multiSourceEvents
      latestRunId
      latestRunAt
      latestRunDurationMs
    }
  }
`;

export const ANALYTICS_HEALTH_QUERY = `
  query AnalyticsHealth {
    pipelineRuns(limit: 10) {
      runId
      startedAt
      durationMs
      sourceCount
      totalEvents
      totalCreated
      totalUpdated
      totalLinked
      totalErrors
      sourceRuns {
        sourceName
        durationMs
        eventCount
        created
        updated
        linked
        errors
        fetchMs
        parseMs
        normalizeMs
        artistMatchMs
        venueMatchMs
        storeMs
        error
        dropped
        warnings
      }
    }
  }
`;

export const ANALYTICS_QUALITY_QUERY = `
  query AnalyticsQuality {
    fieldCompleteness {
      fieldName
      totalEvents
      filledCount
      fillRate
    }
    fieldCompletenessBySource {
      sourceName
      fieldName
      totalEvents
      filledCount
      fillRate
    }
    multiSourceEvents {
      eventId
      title
      sourceCount
      sourceNames
    }
  }
`;

export const ANALYTICS_CONTENT_QUERY = `
  query AnalyticsContent {
    eventsPerVenue(limit: 15) {
      venueName
      venueSlug
      eventCount
    }
    eventsPerDayOfWeek {
      dayOfWeek
      dayName
      eventCount
    }
    eventsPerDate {
      date
      eventCount
    }
    topArtists(limit: 20) {
      artistName
      artistSlug
      eventCount
      venueCount
    }
  }
`;

export const ANALYTICS_SOURCES_QUERY = `
  query AnalyticsSources {
    eventsPerSource {
      sourceName
      eventCount
    }
    sourceOverlap {
      source1
      source2
      sharedEvents
    }
    provenanceWinRates {
      sourceName
      fieldName
      wins
      total
      winRate
    }
    sourceExclusivity {
      sourceName
      exclusiveEvents
      totalEvents
      exclusivityRate
    }
  }
`;

export const ANALYTICS_ISSUES_QUERY = `
  query AnalyticsIssues {
    sourceHealth {
      sourceName
      latestEventCount
      avgEventCount
      lastRunAt
      dropped
      warnings
      status
      message
    }
    nearDuplicates(limit: 30) {
      eventId1
      title1
      eventId2
      title2
      venueName
      eventDate
    }
  }
`;
