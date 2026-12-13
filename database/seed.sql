-- Boardease sample data: the owners, listings, amenities, students, reviews (with their tags and review
-- requests) the app showed as hard-coded data during midterms.
--
-- `npm run server` loads this file automatically, in one transaction, when the `listings` table is
-- empty (set SEED_DATABASE=false to skip it). To load it by hand in phpMyAdmin, select the database,
-- open the SQL tab and run this file after schema.sql.
--
-- Every sample account (owners and students) logs in with the password:  secret123
-- (stored below only as a bcrypt hash). The admin account is admin@boardease.local / admin12345.
--
-- Accounts that already exist (same email) are reused, not changed: `ON DUPLICATE KEY UPDATE
-- id = LAST_INSERT_ID(id)` makes LAST_INSERT_ID() return the existing row's id, so the
-- `SET @var = LAST_INSERT_ID()` lines work either way and an existing password is kept.

SET @pw = '$2b$10$i/Iuj7APRwJsaHX0gLvLjOjfD/UKotZYlRcR4BuB35BCsjSEUTMly';  -- bcrypt of 'secret123'

-- ---------- owners ----------

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Lourdes Cabal', 'lourdes.cabal@email.com', '09171234567', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @lourdes = LAST_INSERT_ID();

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Ramon Abella', 'ramon.abella@email.com', '09181234501', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @ramon = LAST_INSERT_ID();

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Junrey Tan', 'junrey.tan@email.com', '09181234502', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @junrey = LAST_INSERT_ID();

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Ligaya Reyes', 'ligaya.reyes@email.com', '09181234503', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @ligaya = LAST_INSERT_ID();

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Lola Dizon', 'lola.dizon@email.com', '09181234504', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @lola = LAST_INSERT_ID();

INSERT INTO owners (full_name, email, contact_number, password_hash)
VALUES ('Paolo Garcia', 'paolo.garcia@email.com', '09181234505', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @paolo = LAST_INSERT_ID();

-- The sample owners count as verified, so they log straight in to the dashboard and may post.
-- Their credential rows are marked approved but have no photo files (the admin page shows "No photo").
-- INSERT IGNORE keeps any real credentials an owner with the same email already sent.
INSERT IGNORE INTO owner_credentials
  (owner_id, document_type, file_name, mime_type, file_size, width, height, sha256, status)
SELECT o.id, d.document_type, CONCAT('seed-', d.document_type, '.png'), 'image/png', 0, d.width, d.height,
       SHA2(CONCAT('seed:', o.email, ':', d.document_type), 256), 'approved'
FROM owners o
JOIN (SELECT 'valid_id' AS document_type, 1000 AS width, 630 AS height
      UNION ALL SELECT 'business_permit', 707, 1000) d
WHERE o.id IN (@lourdes, @ramon, @junrey, @ligaya, @lola, @paolo);

-- ---------- admin ----------
-- The default admin for the /admin page:  admin@boardease.local  /  admin12345
-- Added only when there is no admin yet. (The server does the same on start-up, using ADMIN_EMAIL and
-- ADMIN_PASSWORD from server/.env when they are set — see server/db.js.)

INSERT INTO admins (full_name, email, password_hash)
SELECT 'Boardease Admin', 'admin@boardease.local', '$2b$10$c1oCcxFfQ30vrOD8Dxz9o.MdJFogQ4GkFyi/7EB5RIevfnS/2wZ5a'  -- bcrypt of 'admin12345'
FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM admins);
SET @admin = (SELECT id FROM admins ORDER BY id LIMIT 1);

-- The approval of each sample owner, as the admin's decision history.
INSERT INTO credential_reviews (owner_id, admin_id, decision, reason)
SELECT o.id, @admin, 'approved', NULL
FROM owners o
WHERE o.id IN (@lourdes, @ramon, @junrey, @ligaya, @lola, @paolo)
  AND NOT EXISTS (SELECT 1 FROM credential_reviews cr WHERE cr.owner_id = o.id);

-- ---------- students (review authors, plus a demo student) ----------

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Ana Reyes', 'ana.reyes@uep.edu.ph', '09171230000', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Maria Santos', 'maria.santos@email.com', '09055551234', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @maria = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Angel Mae Pascual', 'angelmae.pascual@email.com', '09170000001', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @angel = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Kevin Lim', 'kevin.lim@email.com', '09170000002', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @kevin = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('John Paul Dela Cruz', 'johnpaul.delacruz@email.com', '09170000003', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @johnpaul = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Carlo Mendoza', 'carlo.mendoza@email.com', '09170000004', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @carlo = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Rica Bautista', 'rica.bautista@email.com', '09170000005', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @rica = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Mark Anthony Ruiz', 'markanthony.ruiz@email.com', '09170000006', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @mark = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Princess Lopez', 'princess.lopez@email.com', '09170000007', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @princess = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Joy Villanueva', 'joy.villanueva@email.com', '09170000008', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @joy = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Ella Marquez', 'ella.marquez@email.com', '09170000009', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @ella = LAST_INSERT_ID();

INSERT INTO boarders (full_name, email, contact_number, password_hash)
VALUES ('Nathan Co', 'nathan.co@email.com', '09170000010', @pw)
ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
SET @nathan = LAST_INSERT_ID();

-- ---------- amenities ----------

INSERT IGNORE INTO amenities (name) VALUES
  ('Free WiFi'), ('Own CR'), ('Shared CR'), ('Cooking area'), ('Kitchenette'), ('Water 24/7'),
  ('Study tables'), ('Lockers'), ('Laundry area'), ('Aircon'), ('Mini-ref'), ('Security guard'),
  ('Meals available'), ('Garden'), ('Parking'), ('Curfew 9 PM'), ('Curfew 10 PM'), ('Curfew 11 PM'),
  ('No curfew');

-- ---------- listings (the six from the public feed, plus the sample owner's annex) ----------
-- No photos: the app draws a house illustration until an owner uploads some.

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@lourdes, 'sampaguita', 'Sampaguita Girls'' Boarding House', 'Brgy. Rawis, Catarman, Northern Samar', 'Brgy. Rawis',
  1, 'girls', 'shared', 1800, 12, 3, '400 m from UEP',
  'Clean, quiet and safe boarding house for female UEP students. Each room fits 4 boarders with study tables, lockers and fans. Walking distance to the main gate and the public market.');
SET @sampaguita = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @sampaguita, id FROM amenities
WHERE name IN ('Free WiFi', 'Own CR', 'Cooking area', 'Water 24/7', 'Curfew 10 PM', 'Study tables');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@lourdes, 'sampaguita-annex', 'Sampaguita Annex', 'Brgy. Rawis, Catarman, Northern Samar', 'Brgy. Rawis',
  2, 'mixed', 'studio', 2200, 6, 2, NULL,
  'Newer studio units a few streets from the main house, open to both male and female boarders.');
SET @annex = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @annex, id FROM amenities WHERE name IN ('Free WiFi', 'Own CR', 'Cooking area');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@ramon, 'villa-marites', 'Villa Marites Rooms', 'Near UEP Main Gate, Catarman, Northern Samar', 'Near UEP Main Gate',
  2, 'mixed', 'studio', 2500, 8, 1, '150 m from UEP',
  'Private studio units right beside the UEP main gate. Each unit has its own CR, a small kitchenette and a study corner, with separate floors for male and female boarders.');
SET @villa = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @villa, id FROM amenities
WHERE name IN ('Free WiFi', 'Own CR', 'Kitchenette', 'Water 24/7', 'Curfew 11 PM', 'Aircon');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@junrey, 'kuya-jun', 'Kuya Jun''s Bunkhouse', 'Brgy. Dalakit, Catarman, Northern Samar', 'Brgy. Dalakit',
  3, 'boys', 'shared', 1200, 20, 6, '900 m from UEP',
  'Budget-friendly bunkhouse for male students. Double-deck beds with personal lockers, a shared kitchen and a covered laundry area. Tricycles to UEP pass right outside.');
SET @kuyajun = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @kuyajun, id FROM amenities
WHERE name IN ('Free WiFi', 'Shared CR', 'Cooking area', 'Laundry area', 'Curfew 10 PM', 'Lockers');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@ligaya, 'casa-ligaya', 'Casa Ligaya Dormitory', 'Brgy. Narra, Catarman, Northern Samar', 'Brgy. Narra',
  1, 'girls', 'studio', 3000, 10, 0, '600 m from UEP',
  'Quiet dormitory-style studios for female students, with a guard on duty at night. Units come furnished with a bed, study table and cabinet.');
SET @casa = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @casa, id FROM amenities
WHERE name IN ('Free WiFi', 'Own CR', 'Security guard', 'Water 24/7', 'Curfew 9 PM', 'Study tables');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@lola, 'bahay-ni-lola', 'Bahay ni Lola Rooms', 'Brgy. Cervantes, Catarman, Northern Samar', 'Brgy. Cervantes',
  2, 'mixed', 'shared', 1500, 14, 4, '1.2 km from UEP',
  'Family-run house with shared rooms on separate floors for male and female boarders. Home-cooked meals are available on request, and there is a garden for studying outdoors.');
SET @bahay = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @bahay, id FROM amenities
WHERE name IN ('Free WiFi', 'Shared CR', 'Meals available', 'Garden', 'Curfew 10 PM', 'Study tables');

INSERT INTO listings
  (owner_id, slug, name, address, area, zone, gender, room_type, price, total_slots, slots_left, distance_label, description)
VALUES (@paolo, 'palm-studio', 'Palm Studio Apartments', 'Brgy. Poblacion, Catarman, Northern Samar', 'Brgy. Poblacion',
  3, 'mixed', 'studio', 3500, 6, 2, '1 km from UEP',
  'Newly built studio apartments with a private CR, aircon and a mini-ref in every unit. Good for students who want more privacy.');
SET @palm = LAST_INSERT_ID();
INSERT INTO listing_amenities (listing_id, amenity_id)
SELECT @palm, id FROM amenities
WHERE name IN ('Free WiFi', 'Own CR', 'Aircon', 'Mini-ref', 'No curfew', 'Parking');

-- ---------- reviews (dates are relative to when the seed runs) ----------
-- INSERT IGNORE skips a review if that student already reviewed that listing.

INSERT IGNORE INTO reviews (listing_id, boarder_id, rating, body, created_at) VALUES
  (@sampaguita, @maria,    5, 'Very clean and the owner is super approachable. Walking distance to UEP!',             NOW() - INTERVAL 14 DAY),
  (@sampaguita, @angel,    5, 'Safe and quiet, perfect for studying. Curfew is strict but fair.',                     NOW() - INTERVAL 1 MONTH),
  (@sampaguita, @kevin,    4, 'Spacious room and water is always available. Would love faster WiFi.',                 NOW() - INTERVAL 2 MONTH),
  (@sampaguita, @johnpaul, 4, 'Good value for the price. Friendly housemates.',                                       NOW() - INTERVAL 3 MONTH),
  (@villa,      @carlo,    5, 'Right beside the main gate — I wake up 10 minutes before class.',                      NOW() - INTERVAL 7 DAY),
  (@villa,      @rica,     4, 'Private CR is a big plus. Kitchenette is small but enough.',                           NOW() - INTERVAL 1 MONTH),
  (@kuyajun,    @mark,     4, 'Cheapest near campus. Bunk beds are sturdy and the lockers are big.',                  NOW() - INTERVAL 21 DAY),
  (@casa,       @princess, 5, 'Very secure with the night guard. Mrs. Reyes is like a second mom.',                   NOW() - INTERVAL 5 DAY),
  (@casa,       @joy,      5, 'Quiet and clean. The furnished studio saved me a lot of money.',                       NOW() - INTERVAL 2 MONTH),
  (@bahay,      @ella,     5, 'Home-cooked meals are the best part. The garden is great for reviewing.',              NOW() - INTERVAL 14 DAY),
  (@palm,       @nathan,   5, 'Aircon and mini-ref in the room — worth the price for the privacy.',                   NOW() - INTERVAL 1 MONTH);

-- ---------- review tags (what each reviewer liked) ----------

INSERT IGNORE INTO review_tags (review_id, tag)
SELECT r.id, t.tag FROM reviews r
JOIN (
            SELECT @sampaguita AS listing_id, @maria AS boarder_id, 'Clean' AS tag
  UNION ALL SELECT @sampaguita, @maria,    'Friendly owner'
  UNION ALL SELECT @sampaguita, @maria,    'Near UEP'
  UNION ALL SELECT @sampaguita, @angel,    'Safe'
  UNION ALL SELECT @sampaguita, @kevin,    'Clean'
  UNION ALL SELECT @sampaguita, @johnpaul, 'Good value'
  UNION ALL SELECT @villa,      @carlo,    'Near UEP'
  UNION ALL SELECT @villa,      @rica,     'Clean'
  UNION ALL SELECT @kuyajun,    @mark,     'Good value'
  UNION ALL SELECT @casa,       @princess, 'Safe'
  UNION ALL SELECT @casa,       @princess, 'Friendly owner'
  UNION ALL SELECT @casa,       @joy,      'Clean'
  UNION ALL SELECT @casa,       @joy,      'Good value'
  UNION ALL SELECT @bahay,      @ella,     'Friendly owner'
  UNION ALL SELECT @palm,       @nathan,   'Fast WiFi'
) t ON t.listing_id = r.listing_id AND t.boarder_id = r.boarder_id;

-- ---------- review requests ----------
-- Every sample review was allowed by its owner (status 'reviewed'). Maria's request to review the Annex
-- is still waiting, so the sample owner (Lourdes Cabal) has one request to accept or decline.

INSERT IGNORE INTO review_requests (listing_id, boarder_id, status, created_at, responded_at)
SELECT listing_id, boarder_id, 'reviewed', created_at - INTERVAL 2 DAY, created_at - INTERVAL 1 DAY FROM reviews;

INSERT IGNORE INTO review_requests (listing_id, boarder_id, status, created_at)
VALUES (@annex, @maria, 'pending', NOW() - INTERVAL 1 DAY);

-- ---------- messages ----------
-- Two sample chats for the demo student, so the inbox isn't empty on a fresh database.

INSERT IGNORE INTO conversations (boarder_id, owner_id, listing_id)
SELECT b.id, l.owner_id, l.id FROM boarders b JOIN listings l ON l.slug IN ('sampaguita', 'villa-marites')
WHERE b.email = 'ana.reyes@uep.edu.ph';

INSERT INTO messages (conversation_id, sender_role, sender_id, body, created_at, is_read, read_at)
SELECT c.id, t.sender_role, IF(t.sender_role = 'boarder', c.boarder_id, c.owner_id), t.body,
  NOW() - INTERVAL t.minutes_ago MINUTE, t.is_read, IF(t.is_read, NOW(), NULL)
FROM conversations c
JOIN listings l ON l.id = c.listing_id
JOIN boarders b ON b.id = c.boarder_id AND b.email = 'ana.reyes@uep.edu.ph'
JOIN (
            SELECT 'sampaguita' AS slug, 'boarder' AS sender_role, 'Hi po! Is there still a slot for next semester?' AS body, 90 AS minutes_ago, 1 AS is_read
  UNION ALL SELECT 'sampaguita', 'owner',   'Hello! Yes, we still have slots in the girls’ room.', 85, 0
  UNION ALL SELECT 'villa-marites', 'boarder', 'Good day po! Is the studio still available?', 200, 1
  UNION ALL SELECT 'villa-marites', 'owner',   'Yes, the studio is still available.', 180, 1
) t ON t.slug = l.slug
ORDER BY t.minutes_ago DESC;
