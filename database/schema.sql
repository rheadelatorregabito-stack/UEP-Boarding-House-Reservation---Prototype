-- Boardease database (MySQL / MariaDB, e.g. XAMPP): accounts, admins, owner credentials, listings, reservations, messages and reviews
--
-- You don't have to import this by hand: `npm run server` creates the database and tables
-- automatically, then loads database/seed.sql if there are no listings yet. Import them in phpMyAdmin
-- (schema.sql first, then seed.sql) only if you want to set things up yourself.

CREATE DATABASE IF NOT EXISTS boardease
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE boardease;

-- Boarding house owners. Passwords are stored as bcrypt hashes, never as plain text.
CREATE TABLE IF NOT EXISTS owners (
  id             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  full_name      VARCHAR(120)  NOT NULL,
  email          VARCHAR(190)  NOT NULL,
  contact_number VARCHAR(20)   NOT NULL,
  password_hash  VARCHAR(100)  NOT NULL,
  -- Profile (Edit profile): bio, address, social links (full https:// URLs, checked by the server) and
  -- the profile picture, saved in server/uploads/avatars/ (avatar_file is its name).
  bio            VARCHAR(400)  NULL,
  address        VARCHAR(255)  NULL,
  facebook_url   VARCHAR(255)  NULL,
  instagram_url  VARCHAR(255)  NULL,
  messenger_url  VARCHAR(255)  NULL,
  avatar_file    VARCHAR(120)  NULL,
  avatar_updated_at DATETIME(3) NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_owners_email (email)
) ENGINE=InnoDB;

-- Login sessions. The app sends the token with each request instead of the password.
CREATE TABLE IF NOT EXISTS owner_sessions (
  token      CHAR(64)      NOT NULL,
  owner_id   INT UNSIGNED  NOT NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME      NOT NULL,
  PRIMARY KEY (token),
  KEY idx_sessions_owner (owner_id),
  CONSTRAINT fk_sessions_owner FOREIGN KEY (owner_id) REFERENCES owners (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Credential photos. The ENUM allows only the two accepted documents, and the UNIQUE key
-- keeps exactly one row per document per owner (sending again replaces the old photo).
-- The photo itself is saved in server/uploads/; this table stores its details.
CREATE TABLE IF NOT EXISTS owner_credentials (
  id            INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  owner_id      INT UNSIGNED  NOT NULL,
  document_type ENUM('valid_id', 'business_permit') NOT NULL,
  file_name     VARCHAR(120)  NOT NULL,
  mime_type     VARCHAR(30)   NOT NULL,
  file_size     INT UNSIGNED  NOT NULL,
  width         SMALLINT UNSIGNED NOT NULL,
  height        SMALLINT UNSIGNED NOT NULL,
  sha256        CHAR(64)      NOT NULL,
  status        ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  submitted_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_owner_document (owner_id, document_type),
  CONSTRAINT fk_credentials_owner FOREIGN KEY (owner_id) REFERENCES owners (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Admin accounts (the /admin page). The first one is created when the server starts and finds none
-- (ADMIN_EMAIL / ADMIN_PASSWORD in server/.env, see server/db.js). Passwords are bcrypt hashes.
CREATE TABLE IF NOT EXISTS admins (
  id             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  full_name      VARCHAR(120)  NOT NULL,
  email          VARCHAR(190)  NOT NULL,
  password_hash  VARCHAR(100)  NOT NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at  DATETIME      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admins_email (email)
) ENGINE=InnoDB;

-- Admin log-in sessions (admins 1-N admin_sessions). Shorter than owner/student sessions: 12 hours.
CREATE TABLE IF NOT EXISTS admin_sessions (
  token      CHAR(64)      NOT NULL,
  admin_id   INT UNSIGNED  NOT NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME      NOT NULL,
  PRIMARY KEY (token),
  KEY idx_admin_sessions_admin (admin_id),
  CONSTRAINT fk_admin_sessions_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Every approve / reject decision on an owner's credentials (admins 1-N credential_reviews N-1 owners).
-- owner_credentials.status holds the current state; this table keeps the history and the reason.
-- reason is required for a rejection (checked by the server) and optional for an approval.
CREATE TABLE IF NOT EXISTS credential_reviews (
  id          INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  owner_id    INT UNSIGNED  NOT NULL,
  admin_id    INT UNSIGNED  NULL,                    -- NULL if that admin account was deleted later
  decision    ENUM('approved', 'rejected') NOT NULL,
  reason      VARCHAR(500)  NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_credential_reviews_owner (owner_id, created_at),
  KEY idx_credential_reviews_admin (admin_id),
  CONSTRAINT fk_credential_reviews_owner FOREIGN KEY (owner_id) REFERENCES owners (id) ON DELETE CASCADE,
  CONSTRAINT fk_credential_reviews_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- Students (boarders). Passwords are stored as bcrypt hashes, never as plain text.
CREATE TABLE IF NOT EXISTS boarders (
  id             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  full_name      VARCHAR(120)  NOT NULL,
  email          VARCHAR(190)  NOT NULL,
  contact_number VARCHAR(20)   NOT NULL,
  password_hash  VARCHAR(100)  NOT NULL,
  -- Profile (Edit profile): bio, school, social links (full https:// URLs, checked by the server) and
  -- the profile picture, saved in server/uploads/avatars/ (avatar_file is its name).
  bio            VARCHAR(400)  NULL,
  school         VARCHAR(150)  NULL,
  facebook_url   VARCHAR(255)  NULL,
  instagram_url  VARCHAR(255)  NULL,
  messenger_url  VARCHAR(255)  NULL,
  avatar_file    VARCHAR(120)  NULL,
  avatar_updated_at DATETIME(3) NULL,
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_boarders_email (email)
) ENGINE=InnoDB;

-- Student login sessions (same idea as owner_sessions).
CREATE TABLE IF NOT EXISTS boarder_sessions (
  token      CHAR(64)      NOT NULL,
  boarder_id INT UNSIGNED  NOT NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME      NOT NULL,
  PRIMARY KEY (token),
  KEY idx_boarder_sessions_boarder (boarder_id),
  CONSTRAINT fk_boarder_sessions_boarder FOREIGN KEY (boarder_id) REFERENCES boarders (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------------------------
-- Listings, photos, amenities (Phase 2: server/routes/listings.js) and reviews (Phase 4: server/routes/reviews.js).
-- ---------------------------------------------------------------------------------------------

-- Boarding house listings. Each belongs to one owner; deleting the owner deletes their listings.
-- Only 'published' listings of owners with approved credentials appear in the public feed.
-- slug: a short text key for the sample listings ('sampaguita', ...), which the not-yet-migrated
-- reviews and messages screens still use (Phases 4–5); NULL for listings posted in the app.
CREATE TABLE IF NOT EXISTS listings (
  id             INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  owner_id       INT UNSIGNED  NOT NULL,
  slug           VARCHAR(80)   NULL,
  name           VARCHAR(150)  NOT NULL,
  address        VARCHAR(255)  NOT NULL,
  area           VARCHAR(120)  NOT NULL,
  zone           TINYINT UNSIGNED NOT NULL,
  gender         ENUM('boys', 'girls', 'mixed') NOT NULL,
  room_type      ENUM('shared', 'studio') NOT NULL,
  price          INT UNSIGNED  NOT NULL,             -- pesos per month
  total_slots    SMALLINT UNSIGNED NOT NULL,
  slots_left     SMALLINT UNSIGNED NOT NULL,
  distance_label VARCHAR(60)   NULL,                 -- e.g. '400 m from UEP'
  description    TEXT          NOT NULL,
  status         ENUM('published', 'archived') NOT NULL DEFAULT 'published',
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_listings_slug (slug),
  KEY idx_listings_owner (owner_id),
  KEY idx_listings_feed (status, zone, price),
  CONSTRAINT fk_listings_owner FOREIGN KEY (owner_id) REFERENCES owners (id) ON DELETE CASCADE,
  CONSTRAINT chk_listings_zone  CHECK (zone BETWEEN 1 AND 3),
  CONSTRAINT chk_listings_price CHECK (price BETWEEN 300 AND 50000),
  CONSTRAINT chk_listings_slots CHECK (slots_left <= total_slots)
) ENGINE=InnoDB;

-- Listing photos, saved as files in server/uploads/listings/<listing id>/ under random names and served by
-- GET /api/listings/:id/photos/:photoId. sort_order 0 is the cover photo. Up to 10 per listing (checked
-- by the server). Deleting a listing deletes its rows here; the server removes the files.
CREATE TABLE IF NOT EXISTS listing_photos (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  listing_id INT UNSIGNED  NOT NULL,
  file_name  VARCHAR(80)   NOT NULL,
  mime_type  VARCHAR(40)   NOT NULL,
  file_size  INT UNSIGNED  NOT NULL,
  width      SMALLINT UNSIGNED NOT NULL,
  height     SMALLINT UNSIGNED NOT NULL,
  sort_order TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_listing_photos_order (listing_id, sort_order),
  CONSTRAINT fk_listing_photos_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Amenity names, shared by all listings ("Free WiFi", "Own CR", ...).
CREATE TABLE IF NOT EXISTS amenities (
  id   SMALLINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(60)       NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_amenities_name (name)
) ENGINE=InnoDB;

-- Which amenities each listing has (many-to-many).
CREATE TABLE IF NOT EXISTS listing_amenities (
  listing_id INT UNSIGNED      NOT NULL,
  amenity_id SMALLINT UNSIGNED NOT NULL,
  PRIMARY KEY (listing_id, amenity_id),
  CONSTRAINT fk_listing_amenities_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,
  CONSTRAINT fk_listing_amenities_amenity FOREIGN KEY (amenity_id) REFERENCES amenities (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Review requests: a student asks the listing's owner for permission to review it (one request per student
-- per listing). pending → accepted or declined by the owner → reviewed once the review is posted.
-- Deleting that review puts the request back to accepted, so the student may write a new one.
CREATE TABLE IF NOT EXISTS review_requests (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  listing_id   INT UNSIGNED  NOT NULL,
  boarder_id   INT UNSIGNED  NOT NULL,
  status       ENUM('pending', 'accepted', 'declined', 'reviewed') NOT NULL DEFAULT 'pending',
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at DATETIME      NULL,                    -- when the owner accepted or declined
  PRIMARY KEY (id),
  UNIQUE KEY uq_review_requests_one_per_boarder (listing_id, boarder_id),
  KEY idx_review_requests_boarder (boarder_id),
  CONSTRAINT fk_review_requests_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,
  CONSTRAINT fk_review_requests_boarder FOREIGN KEY (boarder_id) REFERENCES boarders (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Reviews: one per student per listing, rated 1 to 5 stars. Posting one needs an accepted review request.
CREATE TABLE IF NOT EXISTS reviews (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  listing_id INT UNSIGNED  NOT NULL,
  boarder_id INT UNSIGNED  NOT NULL,
  rating     TINYINT UNSIGNED NOT NULL,
  body       TEXT          NOT NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reviews_one_per_boarder (listing_id, boarder_id),
  CONSTRAINT fk_reviews_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_boarder FOREIGN KEY (boarder_id) REFERENCES boarders (id) ON DELETE CASCADE,
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB;

-- Tags a student picked for their review (the same choices as the Write Review screen).
CREATE TABLE IF NOT EXISTS review_tags (
  review_id INT UNSIGNED NOT NULL,
  tag       ENUM('Clean', 'Safe', 'Good value', 'Friendly owner', 'Fast WiFi', 'Near UEP') NOT NULL,
  PRIMARY KEY (review_id, tag),
  CONSTRAINT fk_review_tags_review FOREIGN KEY (review_id) REFERENCES reviews (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Average rating and number of reviews per listing, computed from `reviews` (never typed in by hand).
CREATE OR REPLACE VIEW listing_ratings AS
  SELECT l.id AS listing_id, COUNT(r.id) AS review_count, ROUND(AVG(r.rating), 1) AS average_rating
  FROM listings l LEFT JOIN reviews r ON r.listing_id = l.id
  GROUP BY l.id;

-- Password reset codes (Phase 1). Only the SHA-256 hash of each 6-digit code is stored, never the code.
-- A code expires after 10 minutes and stops working after 5 wrong tries; used_at is set once it is used,
-- replaced by a newer code, or used up. account_id points at owners.id or boarders.id, by account_role,
-- so it has no foreign key.
CREATE TABLE IF NOT EXISTS password_resets (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  account_role ENUM('owner', 'boarder') NOT NULL,
  account_id   INT UNSIGNED  NOT NULL,
  code_hash    CHAR(64)      NOT NULL,
  attempts     TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at   DATETIME      NOT NULL,
  used_at      DATETIME      NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_password_resets_account (account_role, account_id, used_at)
) ENGINE=InnoDB;

-- Reservations (Phase 3: server/routes/reservations.js). A student asks for one slot; the owner approves or
-- declines; the student may cancel. Approving takes one of listings.slots_left (in a transaction).
-- The server allows one pending or approved reservation per student per listing.
CREATE TABLE IF NOT EXISTS reservations (
  id           INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  listing_id   INT UNSIGNED  NOT NULL,
  boarder_id   INT UNSIGNED  NOT NULL,
  status       ENUM('pending', 'approved', 'declined', 'cancelled') NOT NULL DEFAULT 'pending',
  move_in_date DATE          NOT NULL,
  note         VARCHAR(300)  NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  responded_at DATETIME      NULL,                    -- when the owner approved or declined
  PRIMARY KEY (id),
  KEY idx_reservations_listing (listing_id, status),
  KEY idx_reservations_boarder (boarder_id),
  CONSTRAINT fk_reservations_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE CASCADE,
  CONSTRAINT fk_reservations_boarder FOREIGN KEY (boarder_id) REFERENCES boarders (id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Messages (Phase 5: server/routes/messages.js). One conversation per student and listing. If the listing
-- is deleted the chat is kept (listing_id becomes NULL).
CREATE TABLE IF NOT EXISTS conversations (
  id         INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  boarder_id INT UNSIGNED  NOT NULL,
  owner_id   INT UNSIGNED  NOT NULL,
  listing_id INT UNSIGNED  NULL,
  created_at TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversations_student_listing (boarder_id, listing_id),
  KEY idx_conversations_owner (owner_id),
  CONSTRAINT fk_conversations_boarder FOREIGN KEY (boarder_id) REFERENCES boarders (id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_owner FOREIGN KEY (owner_id) REFERENCES owners (id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_listing FOREIGN KEY (listing_id) REFERENCES listings (id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- sender_id is boarders.id or owners.id, by sender_role (so it has no foreign key); NULL for the
-- auto-reply helper ('bot'). is_read becomes 1 when the person on the other side has fetched the message
-- (read_at is when).
CREATE TABLE IF NOT EXISTS messages (
  id              INT UNSIGNED  NOT NULL AUTO_INCREMENT,
  conversation_id INT UNSIGNED  NOT NULL,
  sender_role     ENUM('boarder', 'owner', 'bot') NOT NULL,
  sender_id       INT UNSIGNED  NULL,
  body            VARCHAR(1000) NOT NULL,
  created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_read         TINYINT(1)    NOT NULL DEFAULT 0,
  read_at         DATETIME      NULL,
  PRIMARY KEY (id),
  KEY idx_messages_conversation (conversation_id, id),
  CONSTRAINT fk_messages_conversation FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
) ENGINE=InnoDB;
