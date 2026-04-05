import { SourceRegistry } from "./types";
import { createSongkickAdapter } from "./songkick/adapter";
import { createBandsintownAdapter } from "./bandsintown/adapter";
import { createAxsVenueAdapter, SEATTLE_AXS_VENUES } from "./axs-venue/adapter";
import { createTicketmasterAdapter, SEATTLE_TM_VENUES } from "./ticketmaster/adapter";
import { createElCorazonAdapter } from "./el-corazon/adapter";
import { createTractorTavernAdapter } from "./tractor-tavern/adapter";
import { createHighlineAdapter } from "./highline/adapter";
import { createStgPresentsAdapter } from "./stg-presents/adapter";
// Old sg-events adapter disabled — replaced by Tixr API adapter below
// import { createNectarLoungeAdapter } from "./nectar-lounge/adapter";
import { createTixrAdapter, SEATTLE_TIXR_VENUES } from "./tixr/adapter";
import { createClockOutLoungeAdapter } from "./clock-out-lounge/adapter";
import { createVenuePilotAdapter, SEATTLE_VENUEPILOT_VENUES } from "./venuepilot/adapter";
import { createChopSueyAdapter } from "./chop-suey/adapter";
import { createCentralSaloonAdapter } from "./central-saloon/adapter";
import { createRoyalRoomAdapter } from "./royal-room/adapter";
import { createDiceAdapter, SEATTLE_DICE_VENUES } from "./dice/adapter";
import { createRabbitBoxAdapter } from "./rabbit-box/adapter";
import { createKexpAdapter } from "./kexp/adapter";
import { createGoogleCalendarAdapter, SEATTLE_GOOGLE_CALENDAR_VENUES } from "./google-calendar/adapter";

/**
 * Build the default source registry with all known adapters.
 *
 * Adapters are hot-swappable — register or unregister at will.
 * The pipeline only interacts through the SourceRegistry interface.
 */
export function createDefaultRegistry(config: {
  bandsintownAppId: string;
  bandsintownArtists: string[];
  ticketmasterApiKey?: string;
}): SourceRegistry {
  const registry = new SourceRegistry();

  // Scrape-based adapters (no API key needed)
  registry.register(createSongkickAdapter());

  for (const venueConfig of SEATTLE_AXS_VENUES) {
    registry.register(createAxsVenueAdapter(venueConfig));
  }

  registry.register(createElCorazonAdapter());
  registry.register(createTractorTavernAdapter());
  registry.register(createHighlineAdapter());
  registry.register(createStgPresentsAdapter());
  // Old nectar sg-events adapter disabled — replaced by Tixr below
  for (const tixrConfig of SEATTLE_TIXR_VENUES) {
    registry.register(createTixrAdapter(tixrConfig));
  }
  registry.register(createClockOutLoungeAdapter());
  for (const vpConfig of SEATTLE_VENUEPILOT_VENUES) {
    registry.register(createVenuePilotAdapter(vpConfig));
  }
  registry.register(createChopSueyAdapter());
  registry.register(createCentralSaloonAdapter());
  registry.register(createRoyalRoomAdapter());

  registry.register(createRabbitBoxAdapter());
  registry.register(createKexpAdapter());

  for (const venueConfig of SEATTLE_DICE_VENUES) {
    registry.register(createDiceAdapter(venueConfig));
  }

  for (const gcalConfig of SEATTLE_GOOGLE_CALENDAR_VENUES) {
    registry.register(createGoogleCalendarAdapter(gcalConfig));
  }

  // API-based adapters (require keys)
  if (config.bandsintownAppId) {
    registry.register(
      createBandsintownAdapter({
        appId: config.bandsintownAppId,
        artists: config.bandsintownArtists,
      })
    );
  }

  if (config.ticketmasterApiKey) {
    registry.register(
      createTicketmasterAdapter({
        apiKey: config.ticketmasterApiKey,
        venueIds: Object.values(SEATTLE_TM_VENUES),
      })
    );
  }

  return registry;
}
