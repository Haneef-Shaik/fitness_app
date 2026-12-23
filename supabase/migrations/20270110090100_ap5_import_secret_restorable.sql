-- AP-5 follow-up: a backup of public, private, auth and storage could not be restored. The secret's default called
-- extensions.gen_random_bytes, a schema such a backup does not hold, so pg_restore could not create private.import_secret
-- (verify-erasure's restore drill). The one row was written by 20270105090200 and nothing adds another, so the default is
-- dropped; the secret itself, and every record id derived from it, is unchanged.
alter table private.import_secret alter column secret drop default;
