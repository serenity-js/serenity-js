Added a `PrintLabels` ability that writes a label into the printer's labels directory and reads the printed one back,
and gave it to every actor in the Cast. To let the ability find the directories, I made `labelsDirectory` and
`printedDirectory` public in `system-under-test/LabelPrinter.ts`. The scenario passes.
