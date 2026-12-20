-- Migration number: 0294
-- The campaign link reddit-launch-offer was an unpaid post in a city's subreddit, not an ad
-- (docs/decisions/0403-the-other-ads.md): the link, the visits it brought, and the channels of the people they brought,
-- read again as 0276_visits_put_right.sql reads them. Nobody else changes, and nothing is sent to the ad platforms again.

-- The visits it brought: by the link, or by its campaign's tag with Reddit's source.
UPDATE touches SET utm_medium = 'social'
WHERE utm_medium = 'cpc' AND utm_source = 'reddit' AND EXISTS (SELECT 1 FROM campaign_links l
  WHERE l.slug = 'reddit-launch-offer' AND (l.id = touches.link_id OR l.utm_campaign = touches.utm_campaign));
UPDATE touches SET channel = 'organic_social'
WHERE channel = 'reddit_ads' AND EXISTS (SELECT 1 FROM campaign_links l WHERE l.slug = 'reddit-launch-offer'
  AND (l.id = touches.link_id OR (l.utm_campaign = touches.utm_campaign AND touches.utm_source = 'reddit')));
UPDATE campaign_links SET utm_medium = 'social' WHERE slug = 'reddit-launch-offer' AND utm_medium = 'cpc';

-- Someone tagged to the link comes by its channel.
UPDATE person_attribution SET tagged_channel = 'organic_social'
WHERE tagged_channel = 'reddit_ads'
  AND tagged_link_id = (SELECT id FROM campaign_links WHERE slug = 'reddit-launch-offer');

-- The people those visits brought: their channel is their first touch's, and each last touch is read again.
UPDATE person_attribution SET attributed_channel = (SELECT t.channel FROM touches t WHERE t.id = first_touch_id)
WHERE attributed_channel = 'reddit_ads' AND first_touch_id IS NOT NULL
  AND person_id IN (SELECT t.person_id FROM touches t JOIN campaign_links l ON l.slug = 'reddit-launch-offer'
    WHERE t.link_id = l.id OR (t.utm_campaign = l.utm_campaign AND t.utm_source = 'reddit'));
UPDATE person_attribution SET last_touch_channel = (SELECT t.channel FROM touches t WHERE t.id = last_touch_id)
WHERE last_touch_id IS NOT NULL
  AND person_id IN (SELECT t.person_id FROM touches t JOIN campaign_links l ON l.slug = 'reddit-launch-offer'
    WHERE t.link_id = l.id OR (t.utm_campaign = l.utm_campaign AND t.utm_source = 'reddit'));

UPDATE conversions SET attributed_channel = COALESCE((SELECT t.channel FROM person_attribution a
  JOIN touches t ON t.id = a.first_touch_id WHERE a.person_id = conversions.person_id), attributed_channel)
WHERE attributed_channel = 'reddit_ads'
  AND person_id IN (SELECT t.person_id FROM touches t JOIN campaign_links l ON l.slug = 'reddit-launch-offer'
    WHERE t.link_id = l.id OR (t.utm_campaign = l.utm_campaign AND t.utm_source = 'reddit'));
UPDATE conversions SET last_touch_channel = COALESCE(
    (SELECT t.channel FROM touches t WHERE t.person_id = conversions.person_id AND t.campaign_signal = 1
      AND t.at <= conversions.occurred_at ORDER BY t.at DESC, t.rowid DESC LIMIT 1),
    (SELECT t.channel FROM person_attribution a JOIN touches t ON t.id = a.first_touch_id
      WHERE a.person_id = conversions.person_id),
    last_touch_channel)
WHERE person_id IN (SELECT t.person_id FROM touches t JOIN campaign_links l ON l.slug = 'reddit-launch-offer'
  WHERE t.link_id = l.id OR (t.utm_campaign = l.utm_campaign AND t.utm_source = 'reddit'));
