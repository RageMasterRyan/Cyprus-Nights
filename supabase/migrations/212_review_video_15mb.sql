-- 212 (dev note 29): review videos are now made smaller on the phone (~4-5 MB for 20 s), so the store's limit
-- drops from 50 MB to 15 MB (VID_MAX in src/js/03_account.js). Keeps the free plan's 1 GB of file storage.
update storage.buckets set file_size_limit = 15728640 where id = 'review-video';
