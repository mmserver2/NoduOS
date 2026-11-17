ALTER TABLE voip.extension_requests ADD COLUMN mobile_country_code text NOT NULL DEFAULT '55';
ALTER TABLE voip.extension_requests DROP CONSTRAINT extension_requests_mobile_check;
ALTER TABLE voip.extension_requests ADD CONSTRAINT extension_requests_mobile_country_check
 CHECK (mobile_country_code ~ '^[1-9][0-9]{0,2}$' AND mobile ~ '^[0-9]{6,14}$'
   AND length(mobile_country_code)+length(mobile) BETWEEN 8 AND 15
   AND (mobile_country_code <> '55' OR mobile ~ '^[0-9]{10,11}$'));
