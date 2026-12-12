-- Persist month-day schedule anchors so calendar-month advancement does not
-- drift after short months (Jan 30 → Feb 28 → Mar 30, not Mar 28).

ALTER TABLE "RecurringTransaction" ADD COLUMN IF NOT EXISTS "monthDayKind" TEXT;
ALTER TABLE "RecurringTransaction" ADD COLUMN IF NOT EXISTS "monthDayValue" INTEGER;

ALTER TABLE "RecurringFundingRule" ADD COLUMN IF NOT EXISTS "monthDayKind" TEXT;
ALTER TABLE "RecurringFundingRule" ADD COLUMN IF NOT EXISTS "monthDayValue" INTEGER;

-- Backfill absolute day_of_month from the UTC day of the next due/run date.
-- Weekly / biweekly / funding weekly & bimonthly stay null.
UPDATE "RecurringTransaction"
SET
  "monthDayKind" = 'day_of_month',
  "monthDayValue" = EXTRACT(DAY FROM "nextDueDate" AT TIME ZONE 'UTC')::INTEGER
WHERE
  "cadence" IN ('monthly', 'quarterly', 'annual')
  AND ("monthDayKind" IS NULL OR "monthDayValue" IS NULL);

UPDATE "RecurringFundingRule"
SET
  "monthDayKind" = 'day_of_month',
  "monthDayValue" = EXTRACT(DAY FROM "nextRunAt" AT TIME ZONE 'UTC')::INTEGER
WHERE
  "frequency" IN ('monthly', 'every_2mo', 'every_3mo', 'every_6mo', 'annually')
  AND ("monthDayKind" IS NULL OR "monthDayValue" IS NULL);
