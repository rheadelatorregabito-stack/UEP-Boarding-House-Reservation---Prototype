/* The tags a student can pick when writing a review. Must match review_tags.tag in database/schema.sql
   (the server refuses any other tag). Reviews themselves come from the API (src/api/reviews.js). */
export const REVIEW_TAGS = ['Clean', 'Safe', 'Good value', 'Friendly owner', 'Fast WiFi', 'Near UEP'];
