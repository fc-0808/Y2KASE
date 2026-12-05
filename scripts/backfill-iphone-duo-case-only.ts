/**
 * Retired. iPhone Duo sells the same six Style bundles as an iPhone case,
 * priced from DUO_PRICE_TABLE.
 *
 * This script used to force every Duo listing down to Case Only. Running it
 * now would strip grip and charm options, so it refuses to write.
 */
console.error(
  "Retired: iPhone Duo keeps all six styles (Case + Grip + Charm, Case + Grip, Case + Charm, Case Only, Grip Only, Charm Only) at the Duo price list. This script no longer changes listings.",
);
process.exit(1);
