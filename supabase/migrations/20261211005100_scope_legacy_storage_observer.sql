begin;

-- The old purge observes only uploads to its own bucket.
create or replace trigger trg_observe_purge_storage_principal
before insert on storage.objects for each row
when (new.bucket_id = 'yum-review-media')
execute function private.capture_purge_storage_principal();

commit;
