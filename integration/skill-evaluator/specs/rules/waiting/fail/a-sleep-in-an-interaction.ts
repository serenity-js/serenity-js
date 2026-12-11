const Sleep = () => Interaction.where(the`#actor sleeps`, () => new Promise(resolve => setTimeout(resolve, 1000)))
