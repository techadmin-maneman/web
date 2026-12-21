-- A client's own days from one service visit to the next (docs/decisions/0429-a-clients-own-service-interval.md), set by
-- ops on their page or by the technician at a service visit's close; null to follow their package.
ALTER TABLE people ADD COLUMN service_every_days INTEGER CHECK (service_every_days BETWEEN 7 AND 90);

-- The few with their own days, for the reminder's sweep, which reads the least and most days anyone is serviced after.
CREATE INDEX people_own_service_days ON people (service_every_days) WHERE service_every_days IS NOT NULL;
