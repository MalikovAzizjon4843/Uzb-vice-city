-- The colour the player chose, an id from PaintCatalogue. Null: the car has its own colour.
ALTER TABLE garage_cars ADD COLUMN paint text;
