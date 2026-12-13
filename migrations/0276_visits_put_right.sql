-- Migration number: 0276
-- The visits recorded before the rules of docs/decisions/0399-one-tap-on-an-ad-one-landing.md and
-- 0403-the-other-ads.md, put right by them.
-- backfill: every touch, and the attribution and conversions that read them.

-- Meta's click ID alone is no campaign's: Meta adds it to any link tapped in its apps.
UPDATE touches SET campaign_signal = 0
WHERE campaign_signal = 1 AND fbclid IS NOT NULL AND utm_source IS NULL AND utm_medium IS NULL AND utm_campaign IS NULL
  AND gclid IS NULL AND gbraid IS NULL AND wbraid IS NULL AND ctwa_clid IS NULL AND code_kind IS NULL AND link_id IS NULL
  AND declared_channel IS NULL;

-- The ad's tags, which the browser inside Instagram and Facebook wrote onto the pages opened after its landing.
UPDATE touches SET campaign_signal = 0
WHERE campaign_signal = 1 AND via = 'site' AND (utm_content IS NOT NULL OR utm_term IS NOT NULL)
  AND fbclid IS NULL AND gclid IS NULL AND gbraid IS NULL AND wbraid IS NULL AND code_kind IS NULL AND link_id IS NULL
  AND EXISTS (SELECT 1 FROM touches ad WHERE ad.visitor_id = touches.visitor_id AND ad.at < touches.at
    AND COALESCE(ad.fbclid, ad.gclid, ad.gbraid, ad.wbraid) IS NOT NULL AND ad.utm_source IS touches.utm_source
    AND ad.utm_term IS touches.utm_term
    AND REPLACE(ad.utm_content, '+', ' ') IS REPLACE(touches.utm_content, '+', ' '));

-- The Reddit ad's link, made before the list of sources had Reddit in it.
UPDATE campaign_links SET utm_source = 'reddit'
WHERE slug = 'reddit-launch-offer' AND utm_source = 'partner' AND utm_medium = 'cpc';

-- A visit that kept its link's code and lost the link's tags.
UPDATE touches SET (utm_source, utm_medium, utm_campaign) =
  (SELECT l.utm_source, l.utm_medium, l.utm_campaign FROM campaign_links l WHERE l.id = touches.link_id)
WHERE link_id IS NOT NULL AND utm_source IS NULL;

-- A paid tag is an ad's, whoever sells it, and an e-mail's tag an e-mail's. A code or a click ID tells before either,
-- and gave none of these four channels.
UPDATE touches SET channel = CASE
  WHEN LOWER(TRIM(utm_source)) IN ('google', 'youtube') THEN 'google_ads'
  WHEN LOWER(TRIM(utm_source)) IN ('facebook', 'instagram', 'threads', 'fb', 'ig', 'meta', 'whatsapp') THEN 'meta_ads'
  WHEN LOWER(TRIM(utm_source)) IN ('chatgpt', 'chatgpt.com', 'openai') THEN 'chatgpt_ads'
  WHEN LOWER(TRIM(utm_source)) IN ('reddit', 'reddit.com') THEN 'reddit_ads'
  ELSE 'other_ads' END
WHERE channel IN ('direct', 'organic_search', 'organic_social', 'referral_site') AND TRIM(utm_source) <> ''
  AND LOWER(TRIM(utm_medium)) IN ('cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'paid-social', 'display', 'cpm');
UPDATE touches SET channel = 'email'
WHERE channel IN ('direct', 'organic_search', 'organic_social', 'referral_site')
  AND LOWER(TRIM(utm_medium)) = 'email';

-- Google's own app is Google's search.
UPDATE touches SET channel = 'organic_search'
WHERE channel = 'referral_site' AND referrer LIKE 'android-app://com.google.android.googlequicksearchbox%';

-- Each client's channel is their first touch's, but where a code's took its place.
UPDATE conversions SET attributed_channel = COALESCE((SELECT t.channel FROM person_attribution a
  JOIN touches t ON t.id = a.first_touch_id WHERE a.person_id = conversions.person_id), attributed_channel)
WHERE attributed_channel IN ('direct', 'organic_search', 'organic_social', 'referral_site');
UPDATE person_attribution SET attributed_channel = (SELECT t.channel FROM touches t WHERE t.id = first_touch_id)
WHERE first_touch_id IS NOT NULL
  AND attributed_channel IN ('direct', 'organic_search', 'organic_social', 'referral_site');

-- Each client's last touch, and the one when each thing happened, read again from the visits as they now stand.
UPDATE person_attribution SET last_touch_id = COALESCE((SELECT t.id FROM touches t
    WHERE t.person_id = person_attribution.person_id AND t.campaign_signal = 1 ORDER BY t.at DESC, t.rowid DESC LIMIT 1),
  first_touch_id)
WHERE first_touch_id IS NOT NULL;
UPDATE person_attribution SET last_touch_channel = (SELECT t.channel FROM touches t WHERE t.id = last_touch_id)
WHERE last_touch_id IS NOT NULL;
UPDATE conversions SET last_touch_channel = COALESCE(
    (SELECT t.channel FROM touches t WHERE t.person_id = conversions.person_id AND t.campaign_signal = 1
      AND t.at <= conversions.occurred_at ORDER BY t.at DESC, t.rowid DESC LIMIT 1),
    (SELECT t.channel FROM person_attribution a JOIN touches t ON t.id = a.first_touch_id
      WHERE a.person_id = conversions.person_id),
    last_touch_channel)
WHERE last_touch_channel IN ('direct', 'organic_search', 'organic_social', 'referral_site');
