-- AC-F4 / AC-F6 (FX-05): yumshoq flag. Bolalar va reytingsiz janglardagi shubha users.flagged
-- o'rniga review_until = now() + 72 soat qo'yadi: shu vaqtgacha faqat Ommaviy arena yopiq,
-- Bot/Tanishlar/Sinf ochiq; moderator anticheat_flags ni ko'rib chiqadi.
ALTER TABLE users ADD COLUMN IF NOT EXISTS review_until timestamptz;
