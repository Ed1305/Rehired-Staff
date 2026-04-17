CREATE TABLE IF NOT EXISTS monthly_rosters (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  "empCode" TEXT NOT NULL,
  "employeeName" TEXT NOT NULL,
  "startDate" TEXT,
  "team" TEXT,
  "incubation" TEXT,
  "resigned" TEXT,
  "awol" TEXT,
  "terminated" TEXT,
  "failedPractical" TEXT,
  "terminationDate" TEXT,
  "maternityLeave" TEXT,
  "returnDate" TEXT,
  "droppedOutIncubation" TEXT,
  "branch" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "year" INTEGER NOT NULL,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Set up Row Level Security (RLS)
-- We will enable it and allow all for this shared dashboard scenario, 
-- or you can lock it down just to authenticated users if you prefer.
ALTER TABLE monthly_rosters ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read access" 
  ON monthly_rosters FOR SELECT 
  USING (true);

CREATE POLICY "Allow public insert access" 
  ON monthly_rosters FOR INSERT 
  WITH CHECK (true);

CREATE POLICY "Allow public delete access" 
  ON monthly_rosters FOR DELETE 
  USING (true);

CREATE POLICY "Allow public update access" 
  ON monthly_rosters FOR UPDATE 
  USING (true);

-- Turn on Realtime for the table so the app updates instantly for management
ALTER PUBLICATION supabase_realtime ADD TABLE monthly_rosters;
