#!/bin/zsh
# SC-4 evidence: one full run on emulator-5554 from a fresh disposable member, every journey and both theme captures,
# then cleanup with a read-back. Each step logs on its own so one failure does not hide the others.
#   zsh docs/evidence/SC-4/tools/run-all.sh <scratch dir>
# <scratch dir> (outside the repository) receives the credentials file, the logs and the captures.
SCRATCH=$1
T=docs/evidence/SC-4/tools
mkdir -p $SCRATCH/shots/dark $SCRATCH/shots/light
CRED=$SCRATCH/cred.json
node $T/seed.mjs $CRED
node $T/signin.mjs $CRED
for j in diary food recipe targets offline; do
  SC4_SHOTS=$SCRATCH/shots/dark node $T/journey.mjs $j > $SCRATCH/journey-$j.log 2>&1
  echo "journey $j exit $?" >> $SCRATCH/journey-exits.log
done
node $T/capture.mjs dark $SCRATCH/captures > $SCRATCH/capture-dark.log 2>&1; echo "capture dark exit $?" >> $SCRATCH/journey-exits.log
node $T/capture.mjs light $SCRATCH/captures > $SCRATCH/capture-light.log 2>&1; echo "capture light exit $?" >> $SCRATCH/journey-exits.log
python3 $T/compose.py $SCRATCH/captures $SCRATCH/compare > $SCRATCH/compose.log 2>&1; echo "compose exit $?" >> $SCRATCH/journey-exits.log
node $T/cleanup.mjs $CRED > $SCRATCH/cleanup.log 2>&1; echo "cleanup exit $?" >> $SCRATCH/journey-exits.log
echo finished >> $SCRATCH/journey-exits.log
