-- Make-up eligibility: a make-up booked by the student uses one of her
-- own cancellations. A place the teacher gave her by phone (her menu, 5) does not, so it is marked.
ALTER TABLE bookings ADD COLUMN by_teacher INTEGER NOT NULL DEFAULT 0;
